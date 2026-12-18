'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const now = () => new Date().toISOString();
const imageName = /\.(?:png|jpe?g|webp|gif)$/i;

function archiveError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

function readList(file) {
  if (!fs.existsSync(file)) return [];
  try {
    const list = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    if (Array.isArray(list)) return list;
  } catch {
    // Avoid logging user data from the JSON parser.
  }
  throw new Error(`无法导入归档，请检查 ${file}（应为 JSON 数组）`);
}

// Never store request credentials or arbitrary upstream diagnostics.
function metadata(value, apiKey) {
  return JSON.stringify(value, (key, field) => {
    if (/^(?:api[_-]?key|authorization|access[_-]?token|secret|password|cookie|x-api-key)$/i.test(key)) return;
    if (
      typeof apiKey === 'string' &&
      apiKey &&
      typeof field === 'string' &&
      (field === apiKey || (apiKey.length >= 8 && field.includes(apiKey)))
    ) {
      return field.replaceAll(apiKey, '[redacted]');
    }
    return field;
  });
}

function nextNumber(current, match) {
  if (!match) return current;
  const next = Number(match[1]) + 1;
  if (!Number.isSafeInteger(next)) throw new Error('归档编号超出安全范围');
  return Math.max(current, next);
}

const projectQuery = `
  SELECT id, name, note, created_at AS createdAt, updated_at AS updatedAt,
    (SELECT COUNT(*) FROM nodes WHERE project_id = p.id) AS nodeCount,
    (SELECT '/api/projects/' || p.id || '/image/' || id FROM nodes
      WHERE project_id = p.id ORDER BY position DESC LIMIT 1) AS cover
  FROM projects p WHERE trashed IS NULL`;

class Archive {
  constructor(dir) {
    this.pending = new Set();
    this.dir = path.resolve(dir);
    this.projectsDir = path.join(this.dir, 'projects');
    fs.mkdirSync(this.projectsDir, { recursive: true });
    this.db = new DatabaseSync(path.join(this.dir, 'studio.db'));
    try {
      this.db.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
      this.transaction((undo) => {
        const { user_version: version } = this.db.prepare('PRAGMA user_version').get();
        if (version > 1) throw new Error('归档版本较新，请升级应用');
        if (!version) this.migrate(undo);
        this.recoverTasks();
      });
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  close() {
    try {
      for (const id of this.pending) this.finishTask(id, 'interrupted', null);
    } finally {
      this.db.close();
    }
  }

  // Keep network waits outside this synchronous write lock. Undo only files created by this attempt.
  transaction(fn) {
    const undo = [];
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn(undo);
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      try {
        for (const revert of undo.reverse()) revert();
      } finally {
        this.db.exec('ROLLBACK');
      }
      throw error;
    }
  }

  projectDir(pid) {
    if (!/^p\d+$/.test(pid)) throw archiveError(400, 'invalid project id');
    return path.join(this.projectsDir, pid);
  }

  migrate(undo) {
    this.db.exec(`
      CREATE TABLE projects (
        position INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, name TEXT NOT NULL, note TEXT NOT NULL,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL, next_node INTEGER NOT NULL DEFAULT 1,
        trashed TEXT
      );
      CREATE TABLE nodes (
        position INTEGER PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id),
        id TEXT NOT NULL, metadata TEXT NOT NULL CHECK(json_valid(metadata)),
        UNIQUE (project_id, id)
      );
      CREATE INDEX nodes_tree ON nodes(project_id, position);
      CREATE TABLE generation_tasks (
        id INTEGER PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id),
        owner_pid INTEGER NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL,
        finished_at TEXT, status_code INTEGER, node_ids TEXT NOT NULL DEFAULT '[]',
        model TEXT, protocol TEXT, provider TEXT
      );
      CREATE INDEX tasks_recent ON generation_tasks(project_id, id);
      CREATE INDEX tasks_running ON generation_tasks(project_id) WHERE status = 'running';
    `);
    const projects = readList(path.join(this.dir, 'projects.json'));
    const legacy = !projects.length && fs.existsSync(path.join(this.dir, 'tree.json'));
    const rootImages = !projects.length ? fs.readdirSync(this.dir).filter((name) => imageName.test(name)) : [];
    if (!projects.length) {
      const date = now();
      projects.push({
        id: 'p1',
        name: '默认项目',
        note: legacy ? '旧版归档迁移而来' : '',
        createdAt: date,
        updatedAt: date,
      });
    }
    const insertProject = this.db.prepare(
      'INSERT INTO projects(id, name, note, created_at, updated_at, next_node) VALUES(?, ?, ?, ?, ?, ?)',
    );
    const insertNode = this.db.prepare('INSERT INTO nodes(project_id, id, metadata) VALUES(?, ?, ?)');
    for (const p of projects) {
      const dir = this.projectDir(p.id);
      fs.mkdirSync(dir, { recursive: true });
      for (const file of rootImages) {
        const from = path.join(this.dir, file);
        const to = path.join(dir, file);
        if (fs.existsSync(to) && fs.readFileSync(from).equals(fs.readFileSync(to))) continue;
        fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
        undo.push(() => fs.unlinkSync(to));
      }
      const tree = readList(path.join(legacy ? this.dir : dir, 'tree.json'));
      let next = 1;
      for (const file of fs.readdirSync(dir)) next = nextNumber(next, /^n(\d+)\./i.exec(file));
      for (const n of tree) {
        if (typeof n.id !== 'string' || !/^[\w-]+$/.test(n.id)) throw new Error(`${p.id} 节点编号无效`);
        next = nextNumber(next, /^n(\d+)$/.exec(n.id));
      }
      insertProject.run(p.id, p.name ?? p.id, p.note ?? '', p.createdAt ?? now(), p.updatedAt ?? now(), next);
      for (const n of tree) insertNode.run(p.id, n.id, metadata(n));
    }
    this.db.exec('PRAGMA user_version = 1');
  }

  projects() {
    return this.db.prepare(projectQuery + ' ORDER BY p.position').all();
  }

  requireProject(pid) {
    const project = this.db.prepare('SELECT * FROM projects WHERE id = ? AND trashed IS NULL').get(pid);
    if (!project) throw archiveError(404, 'project not found');
    return project;
  }

  createProject(name, note) {
    return this.transaction((undo) => {
      let number = 1;
      for (const { id } of this.db.prepare('SELECT id FROM projects').iterate()) {
        number = nextNumber(number, /^p(\d+)$/.exec(id));
      }
      const trash = path.join(this.dir, '.trash');
      if (fs.existsSync(trash)) {
        for (const name of fs.readdirSync(trash)) number = nextNumber(number, /^p(\d+)-/.exec(name));
      }
      let id = 'p' + number;
      while (fs.existsSync(this.projectDir(id))) id = 'p' + ++number;
      const dir = this.projectDir(id);
      fs.mkdirSync(dir);
      undo.push(() => fs.rmdirSync(dir));
      const date = now();
      this.db
        .prepare('INSERT INTO projects(id, name, note, created_at, updated_at) VALUES(?, ?, ?, ?, ?)')
        .run(id, name, note, date, date);
      return this.db.prepare(projectQuery + ' AND p.id = ?').get(id);
    });
  }

  updateProject(pid, name, note) {
    return this.transaction(() => {
      const p = this.requireProject(pid);
      this.db
        .prepare('UPDATE projects SET name = ?, note = ?, updated_at = ? WHERE id = ?')
        .run(name ?? p.name, note ?? p.note, now(), pid);
      return this.db.prepare(projectQuery + ' AND p.id = ?').get(pid);
    });
  }

  deleteProject(pid) {
    return this.transaction((undo) => {
      this.requireProject(pid);
      if (this.db.prepare('SELECT count(*) AS count FROM projects WHERE trashed IS NULL').get().count <= 1) {
        throw archiveError(400, '至少保留一个项目');
      }
      this.recoverTasks();
      if (this.db.prepare("SELECT 1 FROM generation_tasks WHERE project_id = ? AND status = 'running'").get(pid)) {
        throw archiveError(409, '项目正在生成图片，请等待完成后再删除');
      }
      const src = this.projectDir(pid);
      const dest = path.join(this.dir, '.trash', `${pid}-${Date.now()}`);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.renameSync(src, dest);
      undo.push(() => fs.renameSync(dest, src));
      const trashed = path.relative(this.dir, dest);
      this.db.prepare('UPDATE projects SET trashed = ? WHERE id = ?').run(trashed, pid);
      return trashed;
    });
  }

  tree(pid) {
    return this.db
      .prepare('SELECT metadata FROM nodes WHERE project_id = ? ORDER BY position')
      .all(pid)
      .map((row) => JSON.parse(row.metadata));
  }

  node(pid, id) {
    const row = this.db.prepare('SELECT metadata FROM nodes WHERE project_id = ? AND id = ?').get(pid, id);
    return row && JSON.parse(row.metadata);
  }

  deleteNode(pid, id) {
    return this.transaction(() => {
      this.requireProject(pid);
      const { changes } = this.db.prepare('DELETE FROM nodes WHERE project_id = ? AND id = ?').run(pid, id);
      if (!changes) throw archiveError(404, 'node not found');
      this.db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(now(), pid);
    });
  }

  append(pid, images, fields, { taskId, apiKey } = {}) {
    return this.transaction((undo) => {
      let next = this.requireProject(pid).next_node;
      const dir = this.projectDir(pid);
      const date = now();
      const insert = this.db.prepare('INSERT INTO nodes(project_id, id, metadata) VALUES(?, ?, ?)');
      const nodes = images.map(({ buffer, ext, size }) => {
        if (!/^\.(png|jpg|webp|gif)$/.test(ext) || !buffer?.length) throw new Error('图片数据无效');
        let id, file, fd;
        do {
          if (!Number.isSafeInteger(next + 1)) throw new Error('归档编号超出安全范围');
          id = 'n' + next++;
          file = path.join(dir, id + ext);
          try {
            fd = fs.openSync(file, 'wx');
          } catch (error) {
            if (error.code !== 'EEXIST') throw error;
          }
        } while (fd === undefined);
        undo.push(() => fs.unlinkSync(file));
        try {
          fs.writeFileSync(fd, buffer);
        } finally {
          fs.closeSync(fd);
        }
        const cleaned = JSON.parse(metadata({ ...fields, size }, apiKey));
        const data = JSON.stringify({
          ...cleaned,
          id,
          file: id + ext,
          created: date,
          title: cleaned.title || String(cleaned.prompt || '').slice(0, 24) || id,
        });
        insert.run(pid, id, data);
        return JSON.parse(data);
      });
      this.db.prepare('UPDATE projects SET next_node = ?, updated_at = ? WHERE id = ?').run(next, date, pid);
      if (taskId)
        this.finishTask(
          taskId,
          'succeeded',
          200,
          nodes.map((n) => n.id),
        );
      return nodes;
    });
  }

  recoverTasks() {
    const rows = this.db.prepare("SELECT DISTINCT owner_pid FROM generation_tasks WHERE status = 'running'").all();
    for (const { owner_pid: pid } of rows) {
      try {
        process.kill(pid, 0);
      } catch (error) {
        if (error.code !== 'ESRCH') continue;
        this.db
          .prepare(
            "UPDATE generation_tasks SET status = 'interrupted', finished_at = ? WHERE owner_pid = ? AND status = 'running'",
          )
          .run(now(), pid);
      }
    }
  }

  startTask(pid, { model, protocol, provider, apiKey }) {
    const id = this.transaction(() => {
      this.requireProject(pid);
      const details = JSON.parse(metadata({ model, protocol, provider }, apiKey));
      return this.db
        .prepare(
          `INSERT INTO generation_tasks(project_id, owner_pid, status, created_at, model, protocol, provider)
        VALUES(?, ?, 'running', ?, ?, ?, ?)`,
        )
        .run(pid, process.pid, now(), details.model ?? null, details.protocol ?? null, details.provider ?? null)
        .lastInsertRowid;
    });
    this.pending.add(id);
    return id;
  }

  finishTask(id, status, statusCode, nodeIds = []) {
    this.db
      .prepare(
        `UPDATE generation_tasks SET status = ?, status_code = ?, finished_at = ?, node_ids = ?
      WHERE id = ? AND status = 'running'`,
      )
      .run(status, statusCode, now(), JSON.stringify(nodeIds), id);
    this.pending.delete(id);
  }

  tasks(pid) {
    return this.db
      .prepare(
        `SELECT id, project_id AS projectId, status, created_at AS createdAt,
      finished_at AS finishedAt, status_code AS statusCode, node_ids AS nodeIds, model, protocol, provider
      FROM generation_tasks WHERE project_id = ? ORDER BY id DESC LIMIT 100`,
      )
      .all(pid)
      .map((task) => ({ ...task, nodeIds: JSON.parse(task.nodeIds) }));
  }
}

module.exports = { Archive };
