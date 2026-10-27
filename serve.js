// serve.js — 一体化本地服务
// ① 页面 (/)  ② 官方接口同源代理 (/v1/*)  ③ 本地归档 API (/api/*)
// 用法： npm start  或  node serve.js

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

const PORT = process.env.PORT || 9119;
const UPSTREAM_HOST = 'token.sensenova.cn';
const ROOT = __dirname;
const DIST_DIR = path.join(ROOT, 'dist');
const INDEX = path.join(DIST_DIR, 'index.html');
const OUT_DIR = path.join(ROOT, 'output');
const PROJECTS_DIR = path.join(OUT_DIR, 'projects');
const PROJECTS_FILE = path.join(OUT_DIR, 'projects.json');
const TRASH_DIR = path.join(OUT_DIR, '.trash');
const LEGACY_TREE = path.join(OUT_DIR, 'tree.json');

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
  try { return JSON.parse(fs.readFileSync(projectTreeFile(pid), 'utf8')) || []; }
  catch (e) { return []; }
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
    try { fs.renameSync(path.join(OUT_DIR, f), path.join(projectDir(pid), f)); } catch (e) { /* keep going */ }
  }

  let tree = [];
  if (fs.existsSync(LEGACY_TREE)) {
    try { tree = JSON.parse(fs.readFileSync(LEGACY_TREE, 'utf8')) || []; } catch (e) { tree = []; }
    fs.writeFileSync(projectTreeFile(pid), JSON.stringify(tree, null, 2), 'utf8');
    try { fs.renameSync(LEGACY_TREE, path.join(projectDir(pid), 'tree.legacy.json')); } catch (e) { /* keep going */ }
  } else {
    fs.writeFileSync(projectTreeFile(pid), '[]', 'utf8');
  }

  writeProjects([{
    id: pid,
    name: '默认项目',
    note: tree.length ? '旧版归档迁移而来' : '',
    createdAt: now,
    updatedAt: now,
  }]);
  if (tree.length) console.log(`  已迁移 ${tree.length} 个历史节点到 projects/${pid}/`);
}
bootstrapArchive();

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

// 把 base64（可带 data: 前缀）写成文件
function saveBase64(b64, file) {
  const comma = b64.indexOf(',');
  const data = comma >= 0 ? b64.slice(comma + 1) : b64;
  fs.writeFileSync(file, Buffer.from(data, 'base64'));
}

// 服务端抓取 URL 落盘（绕过浏览器 CORS，CDN 24h 链接也能持久化）
function downloadToFile(urlStr, file) {
  return new Promise((resolve, reject) => {
    const req = https.get(urlStr, (res) => {
      if (res.statusCode !== 200) { reject(new Error('download HTTP ' + res.statusCode)); return; }
      const ws = fs.createWriteStream(file);
      res.pipe(ws);
      ws.on('finish', () => ws.close(() => resolve()));
      ws.on('error', reject);
    });
    req.on('error', reject);
  });
}

// ---- 读取 JSON 请求体 ----
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('error', reject);
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch (e) { reject(e); }
    });
  });
}

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}

// ---- 归档 API ----
// 新版按项目隔离：/api/projects/<pid>/{tree,save,image/<nid>,node/<nid>}
// 旧版路径（/api/tree、/api/save、/api/image/<nid>、/api/node/<nid>）映射到第一个项目。
async function handleApi(req, res, rawPath) {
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
      try { body = await readJsonBody(req); }
      catch (e) { return json(res, 400, { error: 'invalid json body' }); }
      const name = String(body.name || '').trim();
      if (!name) return json(res, 400, { error: '项目名称不能为空' });
      if (name.length > 80) return json(res, 400, { error: '项目名称不能超过 80 个字符' });
      const note = String(body.note || '').trim().slice(0, 500);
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
      try { body = await readJsonBody(req); }
      catch (e) { return json(res, 400, { error: 'invalid json body' }); }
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
      try { fs.renameSync(projectDir(pid), dest); }
      catch (e) { return json(res, 500, { error: '移入回收站失败: ' + e.message }); }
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

    // POST /api/projects/:pid/save
    if (rest === '/save' && req.method === 'POST') {
      let body;
      try { body = await readJsonBody(req); }
      catch (e) { return json(res, 400, { error: 'invalid json body' }); }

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
        '<p style="color:#6d6e7e">当前地址 /api/tree 与 /v1/* 代理仍可正常使用。</p></body>'
    );
  }
  return serveFile(INDEX, res);
}

// ---- output/ 目录浏览 ----
const escHtml = (s) => String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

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
      .map((name) => `<li><a href="/output/${escHtml(rel.replace(/\/$/, ''))}/${encodeURIComponent(name)}" style="color:#cfe0ff">${escHtml(name)}</a></li>`)
      .join('');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(
      '<!doctype html><meta charset="utf-8"><title>output/ · 本地归档</title>' +
        '<body style="background:#0b0b0e;color:#edeef2;font:13px/1.7 ui-monospace,monospace;padding:32px;margin:0">' +
        `<p><a href="/output/" style="color:#a2a3b0">← 所有项目</a></p>` +
        `<h1 style="font-size:15px;font-weight:600">output/${escHtml(rel)}</h1>` +
        `<ul style="padding-left:18px">${links || '<li style="color:#6d6e7e">空目录</li>'}</ul></body>`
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
            `<b style="color:#cfe0ff">${escHtml(n.id)}</b> · ${n.mode === 'edit' ? '编辑' : '生成'} · ${escHtml((n.params && n.params.size) || 'auto')}<br>` +
            `<span style="color:#6d6e7e">${escHtml((n.prompt || '').slice(0, 40))}</span></figcaption></figure>`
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
      '</body>'
  );
}

// ---- 静态文件 ----
function serveFile(file, res) {
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(500, { 'Content-Type': 'text/plain' }); return res.end('read error: ' + err.message); }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(buf);
  });
}

// ---- 官方接口代理 ----
function proxyToUpstream(req, res) {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('error', () => { res.writeHead(400); res.end('bad request'); });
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
      }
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
const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,PATCH,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type,Accept');
  res.setHeader('Access-Control-Max-Age', '86400');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

  const rawPath = decodeURIComponent(req.url.split('?')[0]);

  if (rawPath === '/' || rawPath === '/index.html') return serveApp(res);
  if (rawPath.startsWith('/v1/')) return proxyToUpstream(req, res);
  if (rawPath.startsWith('/api/')) return handleApi(req, res, rawPath);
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

server.listen(PORT, () => {
  const addr = 'http://localhost:' + PORT + '/';
  console.log('\n  SenseNova U1.5 Lite · 图像创作台 + 时间树归档');
  console.log('  ----------------------------------------------');
  console.log('  页面:     ' + addr);
  console.log('  代理上游: https://' + UPSTREAM_HOST + '/v1');
  console.log('  归档目录: ' + path.join(OUT_DIR, 'projects') + '  (' + readProjects().length + ' 个项目)');
  console.log('  按 Ctrl+C 停止\n');
  const cmd =
    process.platform === 'win32' ? `start "" "${addr}"` :
    process.platform === 'darwin' ? `open "${addr}"` :
    `xdg-open "${addr}"`;
  exec(cmd, () => {});
});
