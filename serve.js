// serve.js — 一体化本地服务
// ① 页面 (/)  ② 生成 API (/api/projects/<pid>/generate)  ③ 本地归档 API (/api/*)
// ④ 旧版官方接口同源代理 (/v1/*，保留兼容)
// 用法： npm start  或  node serve.js

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const providers = require('./lib/providers');

const PORT = process.env.PORT || 9119;
// 默认只监听本机：生成端点会带着 API Key 转发到上游，不能暴露给局域网。
// 需要给别的设备用时显式设置 HOST=0.0.0.0。
const HOST = process.env.HOST || '127.0.0.1';
const UPSTREAM_HOST = 'token.sensenova.cn';
const ROOT = __dirname;
const DIST_DIR = path.join(ROOT, 'dist');
const INDEX = path.join(DIST_DIR, 'index.html');
// 测试时用 SENSENOVA_OUT_DIR 指到临时目录，避免动到真实归档
const OUT_DIR = process.env.SENSENOVA_OUT_DIR || path.join(ROOT, 'output');
const PROJECTS_DIR = path.join(OUT_DIR, 'projects');
const PROJECTS_FILE = path.join(OUT_DIR, 'projects.json');
const TRASH_DIR = path.join(OUT_DIR, '.trash');
const LEGACY_TREE = path.join(OUT_DIR, 'tree.json');
// 参考图走 base64，留足空间；测试时用 SENSENOVA_MAX_BODY_BYTES 调小以便测 413
const MAX_BODY_BYTES = Number(process.env.SENSENOVA_MAX_BODY_BYTES) || 150 * 1024 * 1024;
// 单次生成可带的参考图上限（与上游一致）：超了直接 400，不做静默截断
const MAX_REF_IMAGES = 14;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
};

// ---- 项目归档目录 ----
// output/projects.json            项目清单
// output/projects/<pid>/tree.json 每个项目独立的时间树
// output/projects/<pid>/nX.png    该项目的归档图片
function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function readProjects() {
  try {
    const list = JSON.parse(fs.readFileSync(PROJECTS_FILE, 'utf8'));
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}
function writeProjects(list) {
  fs.writeFileSync(PROJECTS_FILE, JSON.stringify(list, null, 2), 'utf8');
}
function nextProjectId(projects) {
  let max = 0;
  for (const p of projects) {
    const m = /^p(\d+)$/.exec(p.id || '');
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return 'p' + (max + 1);
}

const projectDir = (pid) => path.join(PROJECTS_DIR, pid);
const projectTreeFile = (pid) => path.join(projectDir(pid), 'tree.json');

function readTreeOf(pid) {
  try {
    return JSON.parse(fs.readFileSync(projectTreeFile(pid), 'utf8')) || [];
  } catch (e) {
    return [];
  }
}
function writeTreeOf(pid, tree) {
  ensureDir(projectDir(pid));
  fs.writeFileSync(projectTreeFile(pid), JSON.stringify(tree, null, 2), 'utf8');
}

function touchProject(pid) {
  const list = readProjects();
  const p = list.find((x) => x.id === pid);
  if (!p) return;
  p.updatedAt = new Date().toISOString();
  writeProjects(list);
}

function projectSummary(p) {
  const tree = readTreeOf(p.id);
  const last = tree[tree.length - 1];
  return {
    ...p,
    nodeCount: tree.length,
    cover: last ? `/api/projects/${p.id}/image/${last.id}` : null,
  };
}

// 初始化：首次启动把旧版 output/tree.json 与图片迁移进 projects/p1（默认项目）
function bootstrapArchive() {
  ensureDir(OUT_DIR);
  ensureDir(PROJECTS_DIR);

  if (fs.existsSync(PROJECTS_FILE)) {
    for (const p of readProjects()) {
      ensureDir(projectDir(p.id));
      if (!fs.existsSync(projectTreeFile(p.id))) fs.writeFileSync(projectTreeFile(p.id), '[]', 'utf8');
    }
    return;
  }

  const pid = 'p1';
  const now = new Date().toISOString();
  ensureDir(projectDir(pid));

  // 旧版图片按扩展名搬到项目目录，避免文件名与新节点冲突
  const images = fs.readdirSync(OUT_DIR).filter((f) => /\.(png|jpe?g|webp)$/i.test(f));
  for (const f of images) {
    try {
      fs.renameSync(path.join(OUT_DIR, f), path.join(projectDir(pid), f));
    } catch (e) {
      /* keep going */
    }
  }

  let tree = [];
  if (fs.existsSync(LEGACY_TREE)) {
    try {
      tree = JSON.parse(fs.readFileSync(LEGACY_TREE, 'utf8')) || [];
    } catch (e) {
      tree = [];
    }
    fs.writeFileSync(projectTreeFile(pid), JSON.stringify(tree, null, 2), 'utf8');
    try {
      fs.renameSync(LEGACY_TREE, path.join(projectDir(pid), 'tree.legacy.json'));
    } catch (e) {
      /* keep going */
    }
  } else {
    fs.writeFileSync(projectTreeFile(pid), '[]', 'utf8');
  }

  writeProjects([
    {
      id: pid,
      name: '默认项目',
      note: tree.length ? '旧版归档迁移而来' : '',
      createdAt: now,
      updatedAt: now,
    },
  ]);
  if (tree.length) console.log(`  已迁移 ${tree.length} 个历史节点到 projects/${pid}/`);
}

function nextId(tree) {
  let max = 0;
  for (const n of tree) {
    const m = /^n(\d+)$/.exec(n.id || '');
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return 'n' + (max + 1);
}

function extFromFormat(fmt) {
  if (fmt === 'jpeg' || fmt === 'jpg') return '.jpg';
  if (fmt === 'webp') return '.webp';
  return '.png';
}

function extFromMime(mime) {
  const m = String(mime || '').toLowerCase();
  if (m.includes('jpeg') || m.includes('jpg')) return '.jpg';
  if (m.includes('webp')) return '.webp';
  if (m.includes('gif')) return '.gif';
  return '.png';
}

// 把 base64（可带 data: 前缀）写成文件
function saveBase64(b64, file) {
  const comma = b64.indexOf(',');
  const data = comma >= 0 ? b64.slice(comma + 1) : b64;
  fs.writeFileSync(file, Buffer.from(data, 'base64'));
}

function parseDataUrl(value) {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(String(value || ''));
  if (!m) return null;
  const mime = m[1] || 'image/png';
  const data = m[2] ? m[3] : Buffer.from(decodeURIComponent(m[3]), 'utf8').toString('base64');
  return { buffer: Buffer.from(data, 'base64'), mimeType: mime };
}

// 服务端抓取 URL 落盘（绕过浏览器 CORS，CDN 24h 链接也能持久化）
function downloadToFile(urlStr, file) {
  return new Promise((resolve, reject) => {
    const req = https.get(urlStr, (res) => {
      if (res.statusCode !== 200) {
        reject(new Error('download HTTP ' + res.statusCode));
        return;
      }
      const ws = fs.createWriteStream(file);
      res.pipe(ws);
      ws.on('finish', () => ws.close(() => resolve()));
      ws.on('error', reject);
    });
    req.on('error', reject);
  });
}

async function downloadToBuffer(urlStr) {
  let res;
  try {
    res = await fetch(urlStr, { method: 'GET' });
  } catch (e) {
    throw new Error('下载失败：' + e.message, { cause: e });
  }
  if (!res.ok) throw new Error('下载 HTTP ' + res.status);
  const buffer = Buffer.from(await res.arrayBuffer());
  const mimeType = (res.headers.get('content-type') || 'image/png').split(';')[0].trim();
  return { buffer, mimeType };
}

// ---- 读取 JSON 请求体（带大小上限）----
function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let aborted = false;
    req.on('data', (c) => {
      if (aborted) return;
      size += c.length;
      if (size > maxBytes) {
        aborted = true;
        const err = new Error(`请求体超过上限（${Math.round(maxBytes / 1024 / 1024)}MB）`);
        err.statusCode = 413;
        reject(err);
        return;
      }
      chunks.push(c);
    });
    req.on('error', reject);
    req.on('end', () => {
      if (aborted) return;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch (e) {
        reject(e);
      }
    });
  });
}

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}

/**
 * 把前端传来的参考图描述解析成真实字节。
 * 支持三种来源：归档节点 nodeId（服务端直接读盘，省掉一遍 base64 传输）、
 * 上传/粘贴得到的 dataUrl、外部 http(s) 链接。
 */
async function resolveRef(pid, tree, ref) {
  if (!ref || typeof ref !== 'object') throw new Error('参考图描述无效');
  if (ref.nodeId) {
    const node = tree.find((n) => n.id === ref.nodeId);
    if (!node) throw new Error(`参考节点不存在：${ref.nodeId}`);
    const file = path.join(projectDir(pid), path.basename(node.file || ''));
    if (!fs.existsSync(file)) throw new Error(`参考节点图片缺失：${ref.nodeId}`);
    const ext = path.extname(file).toLowerCase();
    return {
      buffer: fs.readFileSync(file),
      mimeType: MIME[ext] || 'image/png',
      source: { nodeId: ref.nodeId },
    };
  }
  if (ref.dataUrl) {
    const parsed = parseDataUrl(ref.dataUrl);
    if (!parsed) throw new Error('参考图 data URL 无法解析');
    return { ...parsed, source: { upload: true } };
  }
  if (ref.url) {
    const u = new URL(ref.url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('参考图链接只支持 http/https');
    const got = await downloadToBuffer(ref.url);
    return { ...got, source: { url: ref.url } };
  }
  throw new Error('参考图缺少 nodeId / dataUrl / url');
}

// ---- 生成：服务端统一发请求 + 直接归档 ----
// POST /api/projects/<pid>/generate
// body: { protocol, baseUrl, apiKey, model, prompt, refs, params, parentId }
// 返回: { nodes, text, revisedPrompt, usage, elapsedMs }
async function handleGenerate(req, res, pid) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch (e) {
    return json(res, e.statusCode || 400, {
      error: { message: e.statusCode === 413 ? e.message : 'invalid json body' },
    });
  }

  const tree = readTreeOf(pid);
  const refs = Array.isArray(body.refs) ? body.refs : [];
  if (refs.length > MAX_REF_IMAGES) {
    return json(res, 400, {
      error: { message: `参考图最多 ${MAX_REF_IMAGES} 张，收到 ${refs.length} 张` },
    });
  }
  let images;
  try {
    images = [];
    for (const ref of refs) images.push(await resolveRef(pid, tree, ref));
  } catch (e) {
    return json(res, 400, { error: { message: `参考图读取失败：${e.message}` } });
  }

  const started = Date.now();
  let result;
  try {
    result = await providers.generate({
      protocol: body.protocol,
      baseUrl: body.baseUrl,
      apiKey: body.apiKey,
      model: body.model,
      prompt: body.prompt,
      images,
      params: body.params || {},
      timeoutMs: body.timeoutMs,
    });
  } catch (e) {
    const status = e.status && e.status >= 400 && e.status < 600 ? e.status : 502;
    return json(res, status, {
      error: {
        message: e.message || '生成失败',
        detail: e.detail || '',
        upstream: e.upstream || null,
      },
    });
  }

  const elapsedMs = Date.now() - started;
  const mode = images.length ? 'edit' : 'generate';
  const parentId = body.parentId || images.find((i) => i.source?.nodeId)?.source.nodeId || null;
  const refSources = images.map((i) => i.source);
  const nodes = [];
  const now = new Date().toISOString();

  ensureDir(projectDir(pid));
  for (const img of result.images) {
    const id = nextId(tree);
    const ext = extFromMime(img.mimeType);
    const file = path.join(projectDir(pid), id + ext);
    fs.writeFileSync(file, img.buffer);
    const node = {
      id,
      parentId,
      mode,
      prompt: body.prompt || '',
      params: body.params || {},
      provider: body.provider || null,
      protocol: body.protocol || null,
      model: body.model || null,
      refs: refSources,
      text: result.text || '',
      revisedPrompt: result.revisedPrompt || '',
      usage: result.usage || null,
      file: id + ext,
      created: now,
      elapsedMs,
      title: body.title || (body.prompt ? String(body.prompt).slice(0, 24) : id),
    };
    tree.push(node);
    nodes.push(node);
  }
  writeTreeOf(pid, tree);
  touchProject(pid);

  return json(res, 200, {
    nodes,
    text: result.text || '',
    revisedPrompt: result.revisedPrompt || '',
    usage: result.usage || null,
    elapsedMs,
    upstream: result.upstream || null,
  });
}

// ---- 归档 API ----
// 新版按项目隔离：/api/projects/<pid>/{tree,generate,save,image/<nid>,node/<nid>}
// 旧版路径（/api/tree、/api/save、/api/image/<nid>、/api/node/<nid>）映射到第一个项目。
async function handleApi(req, res, rawPath) {
  if (rawPath === '/api/health' && req.method === 'GET') {
    return json(res, 200, { ok: true, protocols: providers.PROTOCOLS, host: HOST });
  }

  const legacy = /^\/api\/(tree|save|image\/[\w-]+(?:\.\w+)?|node\/[\w-]+)$/.exec(rawPath);
  if (legacy) {
    const first = readProjects()[0];
    if (!first) return json(res, 404, { error: 'no project available' });
    rawPath = '/api/projects/' + first.id + '/' + legacy[1];
  }

  // ---- 项目集合 ----
  if (rawPath === '/api/projects') {
    if (req.method === 'GET') {
      return json(res, 200, { projects: readProjects().map(projectSummary) });
    }
    if (req.method === 'POST') {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (e) {
        return json(res, e.statusCode || 400, { error: 'invalid json body' });
      }
      const name = String(body.name || '').trim();
      if (!name) return json(res, 400, { error: '项目名称不能为空' });
      if (name.length > 80) return json(res, 400, { error: '项目名称不能超过 80 个字符' });
      const note = String(body.note || '')
        .trim()
        .slice(0, 500);
      const list = readProjects();
      const now = new Date().toISOString();
      const project = { id: nextProjectId(list), name, note, createdAt: now, updatedAt: now };
      ensureDir(projectDir(project.id));
      fs.writeFileSync(projectTreeFile(project.id), '[]', 'utf8');
      list.push(project);
      writeProjects(list);
      return json(res, 200, { project: projectSummary(project) });
    }
  }

  // ---- 单个项目：改名 / 删除（删除是移到 output/.trash）----
  const one = /^\/api\/projects\/(p\d+)$/.exec(rawPath);
  if (one) {
    const pid = one[1];
    const list = readProjects();
    const idx = list.findIndex((p) => p.id === pid);
    if (idx < 0) return json(res, 404, { error: 'project not found' });

    if (req.method === 'PATCH') {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (e) {
        return json(res, e.statusCode || 400, { error: 'invalid json body' });
      }
      if (body.name != null) {
        const name = String(body.name).trim();
        if (!name) return json(res, 400, { error: '项目名称不能为空' });
        if (name.length > 80) return json(res, 400, { error: '项目名称不能超过 80 个字符' });
        list[idx].name = name;
      }
      if (body.note != null) list[idx].note = String(body.note).trim().slice(0, 500);
      list[idx].updatedAt = new Date().toISOString();
      writeProjects(list);
      return json(res, 200, { project: projectSummary(list[idx]) });
    }

    if (req.method === 'DELETE') {
      if (list.length <= 1) return json(res, 400, { error: '至少保留一个项目' });
      ensureDir(TRASH_DIR);
      const dest = path.join(TRASH_DIR, `${pid}-${Date.now()}`);
      try {
        fs.renameSync(projectDir(pid), dest);
      } catch (e) {
        return json(res, 500, { error: '移入回收站失败: ' + e.message });
      }
      list.splice(idx, 1);
      writeProjects(list);
      return json(res, 200, { ok: true, trashed: path.relative(OUT_DIR, dest) });
    }
  }

  // ---- 项目内的时间树与节点 ----
  const pm = /^\/api\/projects\/(p\d+)(\/.*)$/.exec(rawPath);
  if (pm) {
    const pid = pm[1];
    const rest = pm[2];
    if (!readProjects().some((p) => p.id === pid)) return json(res, 404, { error: 'project not found' });

    // GET /api/projects/:pid/tree
    if (rest === '/tree' && req.method === 'GET') {
      return json(res, 200, { tree: readTreeOf(pid) });
    }

    // POST /api/projects/:pid/generate —— 统一生成入口
    if (rest === '/generate' && req.method === 'POST') {
      return handleGenerate(req, res, pid);
    }

    // POST /api/projects/:pid/save —— 旧版：前端拿到图后再归档
    if (rest === '/save' && req.method === 'POST') {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (e) {
        return json(res, e.statusCode || 400, { error: 'invalid json body' });
      }

      const tree = readTreeOf(pid);
      const id = nextId(tree);
      const ext = extFromFormat((body.params && body.params.output_format) || 'png');
      ensureDir(projectDir(pid));
      const file = path.join(projectDir(pid), id + ext);

      try {
        if (body.imageBase64) {
          saveBase64(body.imageBase64, file);
        } else if (body.imageUrl) {
          await downloadToFile(body.imageUrl, file);
        } else {
          return json(res, 400, { error: 'need imageBase64 or imageUrl' });
        }
      } catch (e) {
        return json(res, 502, { error: 'save image failed: ' + e.message });
      }

      const node = {
        id,
        parentId: body.parentId || null,
        mode: body.mode || 'generate',
        prompt: body.prompt || '',
        params: body.params || {},
        provider: body.provider || null,
        protocol: body.protocol || null,
        model: body.model || null,
        file: id + ext,
        created: new Date().toISOString(),
        elapsedMs: body.elapsedMs || null,
        title: body.title || (body.prompt ? body.prompt.slice(0, 24) : id),
      };
      tree.push(node);
      writeTreeOf(pid, tree);
      touchProject(pid);
      return json(res, 200, { node });
    }

    // GET /api/projects/:pid/image/:nid
    const im = /^\/image\/([\w-]+)(\.\w+)?$/.exec(rest);
    if (im && req.method === 'GET') {
      const node = readTreeOf(pid).find((n) => n.id === im[1]);
      if (!node) return json(res, 404, { error: 'node not found' });
      const f = path.join(projectDir(pid), path.basename(node.file || ''));
      if (!fs.existsSync(f)) return json(res, 404, { error: 'file missing' });
      return serveFile(f, res);
    }

    // DELETE /api/projects/:pid/node/:nid —— 仅移出时间树，磁盘文件保留以免破坏其它分支
    const dm = /^\/node\/([\w-]+)$/.exec(rest);
    if (dm && req.method === 'DELETE') {
      const tree = readTreeOf(pid);
      const idx = tree.findIndex((n) => n.id === dm[1]);
      if (idx < 0) return json(res, 404, { error: 'node not found' });
      tree.splice(idx, 1);
      writeTreeOf(pid, tree);
      touchProject(pid);
      return json(res, 200, { ok: true });
    }
  }

  return json(res, 404, { error: 'unknown api path: ' + rawPath });
}

// ---- 前端页面（构建产物 dist/）----
function serveApp(res) {
  if (!fs.existsSync(INDEX)) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(
      '<!doctype html><meta charset="utf-8"><body style="background:#0b0b0e;color:#edeef2;font:14px/1.7 system-ui;padding:48px;max-width:640px;margin:auto">' +
        '<h2 style="font-weight:600">前端尚未构建</h2>' +
        '<p style="color:#a2a3b0">先执行 <code style="background:#17171d;padding:2px 6px;border-radius:4px">npm run build</code> 生成 dist/，' +
        '或者用 <code style="background:#17171d;padding:2px 6px;border-radius:4px">npm run dev</code> 打开开发服务器（http://localhost:5173，自带热更新与 /api /v1 代理）。</p>' +
        '<p style="color:#6d6e7e">当前地址 /api/tree 与 /v1/* 代理仍可正常使用。</p></body>',
    );
  }
  return serveFile(INDEX, res);
}

// ---- output/ 目录浏览 ----
const escHtml = (s) =>
  String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);

function serveOutput(res, rawPath) {
  const rel = rawPath.replace(/^\/output\/?/, '');
  if (rel) {
    const f = path.normalize(path.join(OUT_DIR, rel));
    if (!f.startsWith(OUT_DIR) || !fs.existsSync(f)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 Not Found: ' + rawPath);
    }
    if (fs.statSync(f).isFile()) return serveFile(f, res);
    // 目录列表（projects/<pid>/）
    const entries = fs.readdirSync(f).sort();
    const links = entries
      .map(
        (name) =>
          `<li><a href="/output/${escHtml(rel.replace(/\/$/, ''))}/${encodeURIComponent(name)}" style="color:#cfe0ff">${escHtml(name)}</a></li>`,
      )
      .join('');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(
      '<!doctype html><meta charset="utf-8"><title>output/ · 本地归档</title>' +
        '<body style="background:#0b0b0e;color:#edeef2;font:13px/1.7 ui-monospace,monospace;padding:32px;margin:0">' +
        `<p><a href="/output/" style="color:#a2a3b0">← 所有项目</a></p>` +
        `<h1 style="font-size:15px;font-weight:600">output/${escHtml(rel)}</h1>` +
        `<ul style="padding-left:18px">${links || '<li style="color:#6d6e7e">空目录</li>'}</ul></body>`,
    );
  }

  const projects = readProjects();
  let totalNodes = 0;
  const sections = projects
    .map((p) => {
      const tree = readTreeOf(p.id).slice().reverse();
      totalNodes += tree.length;
      const cards = tree
        .map(
          (n) =>
            `<figure style="margin:0"><a href="/output/projects/${escHtml(p.id)}/${encodeURIComponent(n.file)}" target="_blank">` +
            `<img src="/api/projects/${escHtml(p.id)}/image/${escHtml(n.id)}" alt="${escHtml(n.id)}" style="width:100%;aspect-ratio:1;object-fit:cover;border-radius:8px;border:1px solid #26262f;display:block"></a>` +
            `<figcaption style="font:11px/1.5 ui-monospace,monospace;color:#a2a3b0;margin-top:6px">` +
            `<b style="color:#cfe0ff">${escHtml(n.id)}</b> · ${n.mode === 'edit' ? '编辑' : '生成'} · ${escHtml((n.params && n.params.size) || n.model || 'auto')}<br>` +
            `<span style="color:#6d6e7e">${escHtml((n.prompt || '').slice(0, 40))}</span></figcaption></figure>`,
        )
        .join('');
      return (
        `<section style="margin:0 0 28px">` +
        `<div style="display:flex;align-items:baseline;gap:8px;margin:0 0 10px">` +
        `<h2 style="font:600 13.5px/1.4 system-ui;margin:0">${escHtml(p.name)}</h2>` +
        `<a href="/output/projects/${escHtml(p.id)}/" style="font:10.5px ui-monospace,monospace;color:#6d6e7e;text-decoration:none">${escHtml(p.id)} · ${tree.length} 节点 · 目录 →</a></div>` +
        (tree.length
          ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:16px;max-width:1200px">${cards}</div>`
          : '<p style="color:#6d6e7e;font-size:12px;margin:0">这个项目还没有节点。</p>') +
        '</section>'
      );
    })
    .join('');

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(
    '<!doctype html><meta charset="utf-8"><title>output/ · 本地归档</title>' +
      '<body style="background:#0b0b0e;color:#edeef2;font:14px/1.6 system-ui;padding:32px;margin:0">' +
      `<h1 style="font-size:16px;font-weight:600;margin:0 0 4px">本地归档 output/</h1>` +
      `<p style="color:#6d6e7e;font-size:12px;margin:0 0 24px">${projects.length} 个项目 · ${totalNodes} 个节点</p>` +
      (sections || '<p style="color:#6d6e7e">还没有项目。</p>') +
      '</body>',
  );
}

// ---- 静态文件 ----
function serveFile(file, res) {
  fs.readFile(file, (err, buf) => {
    if (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      return res.end('read error: ' + err.message);
    }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(buf);
  });
}

// ---- 旧版官方接口代理（保留兼容：/v1/* → 商汤上游）----
function proxyToUpstream(req, res) {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('error', () => {
    res.writeHead(400);
    res.end('bad request');
  });
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    const headers = { ...req.headers };
    headers['host'] = UPSTREAM_HOST;
    delete headers['content-length'];
    delete headers['connection'];
    if (body.length) headers['content-length'] = String(body.length);

    const proxyReq = https.request(
      { host: UPSTREAM_HOST, port: 443, path: req.url, method: req.method, headers },
      (proxyRes) => {
        const h = { ...proxyRes.headers };
        delete h['content-length'];
        delete h['transfer-encoding'];
        h['access-control-allow-origin'] = '*';
        res.writeHead(proxyRes.statusCode || 502, h);
        proxyRes.pipe(res);
      },
    );
    proxyReq.on('error', (e) => {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: { message: 'proxy upstream error: ' + e.message } }));
    });
    if (body.length) proxyReq.write(body);
    proxyReq.end();
  });
}

// ---- 主服务 ----
function createServer() {
  providers.setSelfPort(PORT);
  bootstrapArchive();
  return http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,PATCH,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type,Accept');
    res.setHeader('Access-Control-Max-Age', '86400');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }

    const rawPath = decodeURIComponent(req.url.split('?')[0]);

    if (rawPath === '/' || rawPath === '/index.html') return serveApp(res);
    if (rawPath.startsWith('/v1/')) return proxyToUpstream(req, res);
    if (rawPath.startsWith('/api/')) {
      return handleApi(req, res, rawPath).catch((e) => {
        if (!res.headersSent) json(res, 500, { error: { message: 'internal error: ' + e.message } });
        else res.end();
      });
    }
    if (rawPath === '/output' || rawPath.startsWith('/output/')) return serveOutput(res, rawPath);

    // 静态资源：优先 dist/ 构建产物，其次项目目录
    for (const base of [DIST_DIR, ROOT]) {
      const f = path.normalize(path.join(base, rawPath));
      if (f.startsWith(base) && fs.existsSync(f) && fs.statSync(f).isFile()) return serveFile(f, res);
    }

    // SPA 回退
    if (fs.existsSync(INDEX)) return serveFile(INDEX, res);

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found: ' + rawPath);
  });
}

if (require.main === module) {
  const server = createServer();
  server.listen(PORT, HOST, () => {
    const shown = HOST === '0.0.0.0' || HOST === '::' ? 'localhost' : HOST;
    const addr = `http://${shown}:${PORT}/`;
    console.log('\n  图像创作台 · 多模型生图 + 时间树归档');
    console.log('  ----------------------------------------------');
    console.log('  页面:     ' + addr);
    console.log('  监听:     ' + HOST + ':' + PORT + (HOST === '127.0.0.1' ? '（仅本机）' : ''));
    console.log('  协议:     ' + providers.PROTOCOLS.join(' / '));
    console.log('  归档目录: ' + PROJECTS_DIR + '  (' + readProjects().length + ' 个项目)');
    console.log('  按 Ctrl+C 停止\n');
    const cmd =
      process.platform === 'win32'
        ? `start "" "${addr}"`
        : process.platform === 'darwin'
          ? `open "${addr}"`
          : `xdg-open "${addr}"`;
    exec(cmd, () => {});
  });
}

module.exports = { createServer };
