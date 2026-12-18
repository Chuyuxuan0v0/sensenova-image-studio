'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { Archive } = require('../lib/archive');

const image = { ext: '.png', buffer: Buffer.from('archived image') };

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sensenova-archive-'));
  const opened = new Set();
  t.after(() => {
    for (const archive of opened) archive.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return {
    file: (...parts) => path.join(root, ...parts),
    open() {
      const archive = new Archive(root);
      opened.add(archive);
      return archive;
    },
    close(archive) {
      archive.close();
      opened.delete(archive);
    },
  };
}

test('一次性导入项目、树与附件，保留原有顺序、分支和元数据，重启不复活已删项目及节点', (t) => {
  const { file, open, close } = fixture(t);
  const index = [
    { id: 'p9', name: '项目九' },
    { id: 'p2', name: '项目二', note: '旧备注', createdAt: '2020' },
  ];
  const tree = [
    { id: 'n8', file: 'n8.jpg', prompt: '原始', params: { size: 'auto' } },
    { id: 'n3', file: 'n3.png', parentId: 'n8', refs: [{ nodeId: 'n8' }], usage: { count: 1 }, extra: true },
  ];
  const indexFile = file('projects.json');
  const dir = file('projects', 'p2');
  const treeFile = path.join(dir, 'tree.json');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(indexFile, JSON.stringify(index));
  fs.writeFileSync(treeFile, JSON.stringify(tree));
  fs.writeFileSync(path.join(dir, 'n8.jpg'), image.buffer);
  fs.writeFileSync(path.join(dir, 'n12.webp'), 'removed from tree');
  const db = open();
  const projects = db.projects();
  assert.deepEqual(
    projects.map((p) => p.id),
    ['p9', 'p2'],
  );
  assert.equal(projects[1].nodeCount, 2);
  assert.equal(projects[1].createdAt, '2020');
  assert.equal(projects[1].cover, '/api/projects/p2/image/n3');
  assert.deepEqual(db.tree('p2'), tree);
  db.updateProject('p2', '新名字', null);
  db.deleteProject('p9');
  db.deleteNode('p2', 'n8');
  close(db);

  const reopened = open();
  assert.equal(reopened.projects().length, 1);
  assert.equal(reopened.projects()[0].name, '新名字');
  assert.deepEqual(reopened.tree('p2'), [tree[1]]);
  assert.equal(reopened.createProject('新增', '').id, 'p10');
  assert.equal(reopened.append('p2', [image], {})[0].id, 'n13');
  assert.equal(fs.readFileSync(indexFile, 'utf8'), JSON.stringify(index));
  assert.equal(fs.readFileSync(treeFile, 'utf8'), JSON.stringify(tree));
  assert.deepEqual(fs.readFileSync(path.join(dir, 'n8.jpg')), image.buffer);
});

test('旧版根目录归档复制到 p1，原图与 JSON 原样保留', (t) => {
  const { file, open, close } = fixture(t);
  const tree = [{ id: 'n4', file: 'n4.png' }];
  fs.writeFileSync(file('tree.json'), JSON.stringify(tree));
  fs.writeFileSync(file('n4.png'), image.buffer);
  const db = open();
  assert.deepEqual(db.tree('p1'), tree);
  assert.deepEqual(fs.readFileSync(file('projects', 'p1', 'n4.png')), image.buffer);
  assert.deepEqual(fs.readFileSync(file('n4.png')), image.buffer);
  assert.equal(fs.readFileSync(file('tree.json'), 'utf8'), JSON.stringify(tree));
  db.deleteNode('p1', 'n4');
  close(db);
  assert.deepEqual(open().tree('p1'), []);
});

test('损坏的 JSON 不会触发空归档覆盖，修复源文件后能重新迁移', (t) => {
  const { file, open } = fixture(t);
  fs.writeFileSync(file('projects.json'), '[{"id":"p1"},{"id":"p2"}]');
  fs.mkdirSync(file('projects', 'p2'), { recursive: true });
  const treeFile = file('projects', 'p2', 'tree.json');
  fs.writeFileSync(treeFile, '[broken');
  assert.throws(open, /tree\.json/);
  assert.equal(fs.readFileSync(treeFile, 'utf8'), '[broken');
  fs.writeFileSync(treeFile, '[{"id":"n2","file":"n2.jpg"}]');
  const db = open();
  assert.equal(db.projects().length, 2);
  assert.equal(db.tree('p2')[0].id, 'n2');
});

test('多图写入失败整体回滚，保留同名文件，删除尾节点和重启后不复用编号', (t) => {
  const { file, open, close } = fixture(t);
  const db = open();
  const dir = file('projects', 'p1');
  fs.writeFileSync(path.join(dir, 'n1.png'), 'unindexed');
  assert.throws(() => db.append('p1', [image, { ...image, buffer: Buffer.alloc(0) }], {}), /图片数据无效/);
  assert.deepEqual(db.tree('p1'), []);
  assert.deepEqual(fs.readdirSync(dir), ['n1.png']);
  assert.equal(db.append('p1', [image], {})[0].id, 'n2');
  db.deleteNode('p1', 'n2');
  close(db);
  assert.equal(open().append('p1', [image], {})[0].id, 'n3');
  assert.equal(fs.readFileSync(path.join(dir, 'n1.png'), 'utf8'), 'unindexed');
  assert.deepEqual(fs.readFileSync(path.join(dir, 'n2.png')), image.buffer);
});

test('多个连接共享删除保护和编号，删除后的延迟保存不会重建目录', (t) => {
  const { file, open } = fixture(t);
  const first = open();
  const { id } = first.createProject('待删', '');
  const task = first.startTask(id, {});
  const second = open();
  assert.throws(() => second.deleteProject(id), { statusCode: 409 });
  assert.equal(second.append(id, [image], {})[0].id, 'n1');
  assert.equal(first.append(id, [image], {}, { taskId: task })[0].id, 'n2');
  second.deleteProject(id);
  assert.throws(() => first.append(id, [image], {}), { statusCode: 404 });
  assert.ok(!fs.existsSync(file('projects', id)));
});

test('关闭连接仅中断本连接的未完成任务，重启后可删除项目', (t) => {
  const { open, close, file } = fixture(t);
  fs.mkdirSync(file('.trash', 'p41-1000'), { recursive: true });
  const first = open();
  const { id } = first.createProject('重启', '');
  assert.equal(id, 'p42');
  first.startTask(id, {});
  const second = open();
  second.startTask(id, {});
  close(first);
  assert.deepEqual(
    second.tasks(id).map((task) => task.status),
    ['running', 'interrupted'],
  );
  assert.throws(() => second.deleteProject(id), { statusCode: 409 });
  close(second);
  const reopened = open();
  assert.ok(reopened.tasks(id).every((task) => task.status === 'interrupted'));
  assert.ok(reopened.deleteProject(id));
});
