// harness viewer · 本地只读看板逻辑（HARNESS-018）
// 契约：消费 harness snapshot 的 v1 JSON；数据只保留在页面会话；绝不写文件、不发网络请求。
// 安全基线：所有来自快照的外部字符串一律经 textContent/value 渲染，绝不拼接 innerHTML——
// 摘要中的标记字符（如 <img>、**、反引号）原样按文本显示，不做任何解析。
// 结构：纯函数挂在 HarnessViewer 上（Node 测试经 vm 直接调用）；DOM 装配仅在浏览器执行。
(function () {
  'use strict';

  var SUPPORTED_SCHEMA = 1;

  // 与 CLI（src/model.ts CATEGORY_LABEL）同口径的分类文案与顺序。
  var CATEGORY_ORDER = ['executable', 'pendingAuth', 'inProgress', 'reviewPending', 'blocked', 'done', 'unknown'];
  var CATEGORY_LABEL = {
    done: '已完成',
    reviewPending: '待审查',
    executable: '可执行',
    inProgress: '进行中',
    pendingAuth: '待授权',
    blocked: '阻塞',
    unknown: '未知状态',
  };
  var DIAGNOSTIC_LABELS = {
    TASK_STATUS_UNKNOWN: '状态未知：不在配置 known 集内，需人工核对',
    TASKDOC_MISSING: '任务文档缺失',
    TASKDOC_STATUS_CONFLICT: '文档状态与队列不一致（以队列为准，需人工核对）',
    TASK_DEP_CYCLE: '依赖成环：互相等待，需人工拆解',
    TASK_DEPS_INVALID: '依赖字段异常：fail-closed，不推荐执行',
  };

  function isPlainObj(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  function fmtVal(v) {
    if (v === undefined) return 'undefined';
    if (v === null) return 'null';
    if (typeof v === 'string') return JSON.stringify(v);
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    return Array.isArray(v) ? 'array' : 'object';
  }

  /** 校验一份已解析的 JSON 是否为受支持的 v1 快照。失败原因区分：非对象 / 未知 schema / 字段缺失。 */
  function validateSnapshot(data) {
    if (!isPlainObj(data)) return { ok: false, reason: '顶层不是 JSON 对象（收到 ' + fmtVal(data) + '）' };
    if (data.schemaVersion !== SUPPORTED_SCHEMA) {
      return { ok: false, reason: '未知 schema 版本：' + fmtVal(data.schemaVersion) + '（本看板支持 schemaVersion ' + SUPPORTED_SCHEMA + '）' };
    }
    var missing = [];
    if (typeof data.generatedAt !== 'string') missing.push('generatedAt');
    if (!isPlainObj(data.project)) {
      missing.push('project');
    } else {
      if (typeof data.project.name !== 'string' || !data.project.name) missing.push('project.name');
      if (!('queuePath' in data.project)) missing.push('project.queuePath');
    }
    if (!Array.isArray(data.tasks)) missing.push('tasks');
    if (!isPlainObj(data.next)) {
      missing.push('next');
    } else if (typeof data.next.kind !== 'string') {
      missing.push('next.kind');
    }
    if (!Array.isArray(data.warnings)) missing.push('warnings');
    if (missing.length > 0) return { ok: false, reason: '字段缺失：' + missing.join('、') };
    for (var i = 0; i < data.tasks.length; i++) {
      var t = data.tasks[i];
      if (!isPlainObj(t) || typeof t.id !== 'string' || !t.id) {
        return { ok: false, reason: '字段缺失：tasks[' + i + '].id（须为非空字符串）' };
      }
    }
    return { ok: true };
  }

  /** UTC ISO → 本地可读时间；无法解析时原样展示并注明。 */
  function formatTime(iso) {
    if (typeof iso !== 'string' || !iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return iso + '（时间无法解析）';
    var p = function (n) { return n < 10 ? '0' + n : String(n); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + '（本地）';
  }

  /**
   * 工单文字标识（颜色为第二通道，文字本身完整表意）：
   * 可执行 / 待授权 / 依赖阻塞（含依赖字段异常、成环）/ 文档缺失 / 状态未知。
   */
  function markersFor(task) {
    var out = [];
    var codes = Array.isArray(task.diagnosticCodes) ? task.diagnosticCodes : [];
    var deps = Array.isArray(task.dependencies) ? task.dependencies : [];
    if (task.category === 'executable' && task.queueReady === true) out.push({ text: '可执行', cls: 'marker-ready' });
    if (task.category === 'pendingAuth') out.push({ text: '待授权', cls: 'marker-auth' });
    if (codes.indexOf('TASK_DEP_CYCLE') >= 0) out.push({ text: '依赖成环', cls: 'marker-dep' });
    if (codes.indexOf('TASK_DEPS_INVALID') >= 0) out.push({ text: '依赖字段异常', cls: 'marker-dep' });
    if (task.category === 'executable' && task.queueReady !== true && deps.some(function (d) { return !d.ok; })) {
      out.push({ text: '依赖阻塞', cls: 'marker-dep' });
    }
    if (task.category === 'unknown') out.push({ text: '状态未知', cls: 'marker-unknown' });
    if (!task.document || task.document.exists !== true) out.push({ text: '文档缺失', cls: 'marker-missing' });
    return out;
  }

  /** 列表筛选：状态分类 + 关键词（工单 ID 或摘要，大小写不敏感的包含匹配）。 */
  function filterTasks(tasks, filter) {
    var cat = filter.category || '';
    var q = (filter.query || '').trim().toLowerCase();
    return tasks.filter(function (t) {
      if (cat && t.category !== cat) return false;
      if (!q) return true;
      var id = (typeof t.id === 'string' ? t.id : '').toLowerCase();
      var summary = (typeof t.summary === 'string' ? t.summary : '').toLowerCase();
      return id.indexOf(q) >= 0 || summary.indexOf(q) >= 0;
    });
  }

  /** 队列来源定位短语；queuePath 为 null（根外路径）时明确「路径不可用」。 */
  function sourceLocator(queuePath, queueLine) {
    if (!queuePath) return '，队列路径不可用';
    var line = Number.isInteger(queueLine) && queueLine > 0 ? ' 第 ' + queueLine + ' 行' : '';
    return '，队列 ' + queuePath + line;
  }

  function canExecuteHandoff(task) {
    return task.queueReady === true && !!task.document && task.document.exists === true;
  }

  function canReviewHandoff(task) {
    return task.category === 'reviewPending' && !!task.document && task.document.exists === true;
  }

  function roleBits(task) {
    return (task.priority || 'P?') + ' · ' + (task.role || '—');
  }

  /** 执行交接短句：队列就绪且任务文档在位。纯文本，由人回对应项目让 CLI 实时核对。 */
  function handoffExecuteText(projectName, task, meta) {
    return (
      '【harness 执行交接】项目「' + projectName + '」任务 ' + task.id + '（' + roleBits(task) + '）：' +
      '队列就绪、任务文档在位（快照 ' + meta.generatedAtText + sourceLocator(meta.queuePath, task.queueLine) + '）。' +
      '请回该项目实时核对 harness task ' + task.id + '，核对通过后以 harness prompt ' + task.id + ' 领取执行。'
    );
  }

  /** 审查交接短句：待审查且任务文档在位。 */
  function handoffReviewText(projectName, task, meta) {
    return (
      '【harness 审查交接】项目「' + projectName + '」任务 ' + task.id + '（' + roleBits(task) + '）：' +
      '待审查、任务文档在位（快照 ' + meta.generatedAtText + sourceLocator(meta.queuePath, task.queueLine) + '）。' +
      '请回该项目实时核对 harness task ' + task.id + '，核对通过后以 harness review ' + task.id + ' 进入独立审查。'
    );
  }

  /** 不提供交接短句的原因（优先级：授权 > 文档 > 就绪 > 状态范围）。 */
  function handoffUnavailableReason(task) {
    if (task.category === 'pendingAuth') return '待授权任务不提供交接短句：未获用户批准，不得推荐执行。';
    if (!task.document || task.document.exists !== true) return '任务文档缺失，不提供交接短句：请先补齐文档（以 CLI 实时核对为准）。';
    if (task.category === 'executable' && task.queueReady !== true) return '队列未就绪（依赖未完成或字段异常），暂不提供执行交接。';
    return '当前分类（' + (CATEGORY_LABEL[task.category] || task.category || '—') + '）不在交接范围：仅「队列就绪且文档在位」提供执行交接、「待审查且文档在位」提供审查交接。';
  }

  /** next.kind=none 的解释（仅由快照字段推导，不猜测）。 */
  function nextNoneReason(tasks) {
    if (!tasks.length) return '合法空队列：本次快照没有任务，CLI 无推荐。';
    var hasExecutable = tasks.some(function (t) { return t.category === 'executable'; });
    if (hasExecutable) return '存在可执行任务但均未就绪（依赖未完成 / 依赖字段异常 / 成环），CLI 未给出推荐。';
    return '队列中没有可执行状态的任务，CLI 未给出推荐。';
  }

  /**
   * 直接依赖条目（一层，不递归展开）。缺失依赖保留占位并给出原因；
   * resolved 指向同项目内可切换的任务视图。列表本身就是键盘可操作的等价依赖列表。
   */
  function dependencyEntries(task, byId) {
    var deps = Array.isArray(task.dependencies) ? task.dependencies : [];
    return deps.map(function (d) {
      var resolved = byId.get(d.id) || null;
      var stateText;
      if (d.missing) stateText = '不在队列中——保留占位，请人工核对队列';
      else if (d.ok) stateText = '已完成';
      else stateText = '未完成（' + (d.status || '—') + '）';
      return {
        id: d.id,
        status: d.status || '—',
        category: d.category || 'unknown',
        ok: d.ok === true,
        missing: d.missing === true,
        resolved: resolved,
        stateText: stateText,
        label: CATEGORY_LABEL[d.category] || d.category || '未知分类',
      };
    });
  }

  // ---- 纯逻辑结束，以下为浏览器装配 ----

  // 页面挂钩清单：tests/viewer.test.mjs 校验这些 id 在 index.html 中全部存在。
  var ELEMENT_IDS = [
    'file-input', 'import-errors', 'project-tabs', 'empty-state', 'board',
    'project-name', 'project-queue-path', 'project-generated-at', 'project-file-name', 'project-task-count',
    'project-warnings', 'next-body', 'status-counts', 'filter-status', 'filter-keyword', 'filter-clear',
    'task-list', 'task-detail', 'detail-title', 'detail-facts', 'detail-markers', 'detail-diagnostics',
    'detail-blocker', 'detail-source', 'detail-deps', 'detail-handoff',
  ];

  var HarnessViewer = {
    ELEMENT_IDS: ELEMENT_IDS,
    SUPPORTED_SCHEMA: SUPPORTED_SCHEMA,
    CATEGORY_ORDER: CATEGORY_ORDER,
    CATEGORY_LABEL: CATEGORY_LABEL,
    DIAGNOSTIC_LABELS: DIAGNOSTIC_LABELS,
    validateSnapshot: validateSnapshot,
    formatTime: formatTime,
    markersFor: markersFor,
    filterTasks: filterTasks,
    sourceLocator: sourceLocator,
    canExecuteHandoff: canExecuteHandoff,
    canReviewHandoff: canReviewHandoff,
    handoffExecuteText: handoffExecuteText,
    handoffReviewText: handoffReviewText,
    handoffUnavailableReason: handoffUnavailableReason,
    nextNoneReason: nextNoneReason,
    dependencyEntries: dependencyEntries,
  };

  var g = typeof window !== 'undefined' ? window : globalThis;
  g.HarnessViewer = HarnessViewer;

  function byId(id) {
    return document.getElementById(id);
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function dlRow(dl, term, valueNode, valueClass) {
    dl.appendChild(el('dt', null, term));
    var dd = el('dd', valueClass || null);
    if (typeof valueNode === 'string') dd.textContent = valueNode;
    else if (valueNode) dd.appendChild(valueNode);
    dl.appendChild(dd);
  }

  // 会话状态：projects 按「导入文件 + 序号」区分——同名项目 / 相同工单 ID 各自独立。
  var state = { projects: [], seq: 0, activeKey: null, selectedId: null, filter: { category: '', query: '' } };

  function activeProject() {
    for (var i = 0; i < state.projects.length; i++) {
      if (state.projects[i].key === state.activeKey) return state.projects[i];
    }
    return null;
  }

  function importFiles(fileList) {
    var files = Array.prototype.slice.call(fileList);
    if (!files.length) return Promise.resolve();
    var errors = [];
    var added = [];
    var chain = Promise.resolve();
    files.forEach(function (file) {
      chain = chain.then(function () {
        return file.text().then(
          function (text) {
            var data;
            try {
              data = JSON.parse(text);
            } catch (e) {
              errors.push({ fileName: file.name, reason: 'JSON 解析错误：' + (e && e.message ? e.message : String(e)) });
              return;
            }
            var check = validateSnapshot(data);
            if (!check.ok) {
              errors.push({ fileName: file.name, reason: check.reason });
              return;
            }
            state.seq += 1;
            var entry = {
              key: file.name + '#' + state.seq,
              fileName: file.name,
              snapshot: data,
              generatedAtText: formatTime(data.generatedAt),
            };
            state.projects.push(entry);
            added.push(entry);
          },
          function (err) {
            errors.push({ fileName: file.name, reason: '文件读取失败：' + (err && err.message ? err.message : String(err)) });
          },
        );
      });
    });
    return chain.then(function () {
      renderImportErrors(errors);
      if (added.length > 0) {
        state.activeKey = added[0].key;
        state.selectedId = null;
      }
      renderAll();
    });
  }

  function renderImportErrors(errors) {
    var box = byId('import-errors');
    while (box.firstChild) box.removeChild(box.firstChild);
    if (!errors.length) return;
    box.appendChild(el('p', null, errors.length + ' 个文件导入失败（已导入项目不受影响，保持各自快照时间）：'));
    errors.forEach(function (e) {
      box.appendChild(el('div', 'import-error', '「' + e.fileName + '」导入失败——' + e.reason));
    });
  }

  function removeProject(key) {
    state.projects = state.projects.filter(function (p) { return p.key !== key; });
    if (state.activeKey === key) {
      state.activeKey = state.projects.length ? state.projects[state.projects.length - 1].key : null;
      state.selectedId = null;
    }
    renderAll();
  }

  function renderTabs() {
    var nav = byId('project-tabs');
    while (nav.firstChild) nav.removeChild(nav.firstChild);
    nav.hidden = state.projects.length === 0;
    state.projects.forEach(function (p) {
      var tab = el('button', 'project-tab');
      tab.type = 'button';
      tab.setAttribute('aria-current', p.key === state.activeKey ? 'true' : 'false');
      tab.appendChild(el('span', null, p.snapshot.project.name));
      tab.appendChild(el('span', 'tab-file', p.fileName));
      tab.title = '快照：' + p.generatedAtText;
      tab.addEventListener('click', function () {
        state.activeKey = p.key;
        state.selectedId = null;
        state.filter = { category: '', query: '' }; // 切换项目时重置筛选——避免上一个项目的关键词让新项目首屏呈现「筛选无匹配」
        renderAll();
      });
      var rm = el('button', 'tab-remove', '×');
      rm.type = 'button';
      rm.title = '移除该项目的导入（不影响其他项目）';
      rm.setAttribute('aria-label', '移除项目 ' + p.snapshot.project.name + '（' + p.fileName + '）');
      rm.addEventListener('click', function (ev) {
        ev.stopPropagation();
        removeProject(p.key);
      });
      tab.appendChild(rm);
      nav.appendChild(tab);
    });
  }

  function taskById(snapshot) {
    var map = new Map();
    (snapshot.tasks || []).forEach(function (t) {
      if (!map.has(t.id)) map.set(t.id, t); // 队列内重复 ID 以解析警告为准，看板取首个
    });
    return map;
  }

  function renderProjectMeta(p) {
    var s = p.snapshot;
    byId('project-name').textContent = '项目看板：' + s.project.name;
    var qp = byId('project-queue-path');
    qp.textContent = '';
    if (s.project.queuePath) {
      var code = el('code', null, s.project.queuePath);
      qp.appendChild(code);
    } else {
      qp.appendChild(el('span', 'path-na', '路径不可用（无法表示为项目根内相对路径）'));
    }
    byId('project-generated-at').textContent = p.generatedAtText + '（ISO：' + s.generatedAt + '）';
    byId('project-file-name').textContent = p.fileName;
    byId('project-task-count').textContent = String(s.tasks.length) + ' 项';

    var wbox = byId('project-warnings');
    while (wbox.firstChild) wbox.removeChild(wbox.firstChild);
    var warnings = Array.isArray(s.warnings) ? s.warnings : [];
    wbox.hidden = warnings.length === 0;
    if (warnings.length) {
      wbox.appendChild(el('h3', null, '队列解析警告（来自快照 warnings）'));
      var ul = el('ul');
      warnings.forEach(function (w) { ul.appendChild(el('li', null, String(w))); });
      wbox.appendChild(ul);
    }
  }

  function renderNext(p) {
    var box = byId('next-body');
    while (box.firstChild) box.removeChild(box.firstChild);
    var next = p.snapshot.next;
    if (next && next.kind === 'execute') {
      var line = el('div', 'next-execute');
      var btn = el('button', 'next-task', next.taskId);
      btn.type = 'button';
      btn.title = '打开任务详情';
      btn.addEventListener('click', function () { selectTask(next.taskId); });
      line.appendChild(el('span', null, '推荐执行：'));
      line.appendChild(btn);
      var m = next.model || {};
      line.appendChild(el('span', 'next-model', '通道 ' + (m.channel || '—') + ' · ' + (m.model || '—') + ' / ' + (m.app || '—') + '（' + (m.duty || '—') + '）'));
      box.appendChild(line);
      var alts = Array.isArray(next.alternativeIds) ? next.alternativeIds : [];
      if (alts.length) {
        var altLine = el('div', 'next-alts', '备选：');
        alts.forEach(function (id) {
          var b = el('button', null, id);
          b.type = 'button';
          b.title = '打开任务详情';
          b.addEventListener('click', function () { selectTask(id); });
          altLine.appendChild(b);
        });
        box.appendChild(altLine);
      }
    } else {
      var none = el('p', 'next-none');
      none.appendChild(el('strong', null, '无推荐。'));
      none.appendChild(document.createTextNode(nextNoneReason(p.snapshot.tasks)));
      box.appendChild(none);
    }
  }

  function renderCountsAndFilters(p) {
    var counts = new Map();
    CATEGORY_ORDER.forEach(function (c) { counts.set(c, 0); });
    p.snapshot.tasks.forEach(function (t) {
      counts.set(t.category, (counts.get(t.category) || 0) + 1);
    });

    var chipBox = byId('status-counts');
    while (chipBox.firstChild) chipBox.removeChild(chipBox.firstChild);
    var all = el('button', 'status-chip', '全部');
    all.type = 'button';
    all.setAttribute('aria-pressed', state.filter.category === '' ? 'true' : 'false');
    all.appendChild(el('span', 'chip-count', String(p.snapshot.tasks.length)));
    all.addEventListener('click', function () { setCategory(''); });
    chipBox.appendChild(all);
    CATEGORY_ORDER.forEach(function (c) {
      var n = counts.get(c) || 0;
      if (!n) return;
      var chip = el('button', 'status-chip', CATEGORY_LABEL[c]);
      chip.type = 'button';
      chip.setAttribute('aria-pressed', state.filter.category === c ? 'true' : 'false');
      chip.appendChild(el('span', 'chip-count', String(n)));
      chip.addEventListener('click', function () { setCategory(c); });
      chipBox.appendChild(chip);
    });

    var sel = byId('filter-status');
    while (sel.firstChild) sel.removeChild(sel.firstChild);
    var optAll = el('option', null, '全部分类');
    optAll.value = '';
    sel.appendChild(optAll);
    CATEGORY_ORDER.forEach(function (c) {
      var n = counts.get(c) || 0;
      if (!n) return;
      var opt = el('option', null, CATEGORY_LABEL[c] + '（' + n + '）');
      opt.value = c;
      sel.appendChild(opt);
    });
    sel.value = state.filter.category;
    if (sel.value !== state.filter.category) {
      // 当前筛选分类在新项目里不存在：回到全部
      state.filter.category = '';
      sel.value = '';
    }
    byId('filter-keyword').value = state.filter.query;
  }

  function setCategory(cat) {
    state.filter.category = cat;
    renderAll();
  }

  function renderTaskList(p) {
    var box = byId('task-list');
    while (box.firstChild) box.removeChild(box.firstChild);
    var tasks = p.snapshot.tasks;
    if (!tasks.length) {
      box.appendChild(el('p', 'list-empty', '合法空队列：本次快照 tasks 为空，没有可展示的工单。'));
      return;
    }
    var shown = filterTasks(tasks, state.filter);
    if (!shown.length) {
      var msg = el('p', 'list-empty', '筛选无匹配：当前条件下没有工单（状态：' + (state.filter.category ? CATEGORY_LABEL[state.filter.category] || state.filter.category : '全部') + '；关键词：' + (state.filter.query.trim() || '无') + '）。');
      var retry = el('button', 'retry', '清除筛选');
      retry.type = 'button';
      retry.addEventListener('click', function () {
        state.filter = { category: '', query: '' };
        renderAll();
      });
      msg.appendChild(retry);
      box.appendChild(msg);
      return;
    }
    shown.forEach(function (t) {
      var row = el('button', 'task-row');
      row.type = 'button';
      row.setAttribute('aria-current', t.id === state.selectedId ? 'true' : 'false');
      row.setAttribute('aria-label', t.id + '，' + (CATEGORY_LABEL[t.category] || t.category) + '，' + (t.summary || '无摘要'));
      var idCol = el('span', 't-id', t.id);
      var stCol = el('span', 't-status', (t.statusRaw || t.status || '—') + ' · ' + (CATEGORY_LABEL[t.category] || t.category || '未知分类'));
      var main = el('span', 't-main');
      main.appendChild(el('span', 't-summary', t.summary || '（无摘要）'));
      markersFor(t).forEach(function (mk) {
        main.appendChild(el('span', 'marker ' + mk.cls, mk.text));
      });
      main.appendChild(el('span', 't-role', roleBits(t)));
      row.appendChild(idCol);
      row.appendChild(stCol);
      row.appendChild(main);
      row.addEventListener('click', function () { selectTask(t.id); });
      box.appendChild(row);
    });
  }

  function selectTask(id) {
    state.selectedId = id;
    renderTabs();
    renderBoard();
    var detail = byId('task-detail');
    if (detail && !detail.hidden) detail.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function renderDetail(p) {
    var detail = byId('task-detail');
    var task = state.selectedId ? taskById(p.snapshot).get(state.selectedId) : null;
    if (!task) {
      detail.hidden = true;
      return;
    }
    detail.hidden = false;
    byId('detail-title').textContent = '任务详情：' + task.id;

    var facts = byId('detail-facts');
    while (facts.firstChild) facts.removeChild(facts.firstChild);
    dlRow(facts, '状态', (task.statusRaw || task.status || '—') + ' → 分类：' + (CATEGORY_LABEL[task.category] || task.category || '未知分类'));
    dlRow(facts, '优先级 / 角色', roleBits(task));
    dlRow(facts, '摘要', task.summary || '（无摘要）');
    dlRow(facts, '队列就绪（queueReady）', task.queueReady === true ? '是：可执行且直接依赖全部完成' : '否');

    var markers = byId('detail-markers');
    while (markers.firstChild) markers.removeChild(markers.firstChild);
    var mks = markersFor(task);
    if (mks.length) mks.forEach(function (mk) { markers.appendChild(el('span', 'marker ' + mk.cls, mk.text)); });
    else markers.appendChild(el('span', 'marker marker-done', '无异常标识'));

    var diags = byId('detail-diagnostics');
    while (diags.firstChild) diags.removeChild(diags.firstChild);
    (Array.isArray(task.diagnosticCodes) ? task.diagnosticCodes : []).forEach(function (code) {
      diags.appendChild(el('span', 'diag', code + ' · ' + (DIAGNOSTIC_LABELS[code] || '未知诊断码')));
    });

    byId('detail-blocker').textContent = task.blocker ? '阻塞原因：' + task.blocker : '';

    var source = byId('detail-source');
    while (source.firstChild) source.removeChild(source.firstChild);
    if (p.snapshot.project.queuePath) {
      dlRow(source, '队列来源', p.snapshot.project.queuePath + (Number.isInteger(task.queueLine) && task.queueLine > 0 ? '（第 ' + task.queueLine + ' 行）' : ''));
    } else {
      dlRow(source, '队列来源', '路径不可用（无法表示为项目根内相对路径）', 'path-na');
    }
    if (task.document && task.document.path) {
      dlRow(source, '任务文档', task.document.path);
    } else {
      dlRow(source, '任务文档', '路径不可用（null）', 'path-na');
    }
    var exists = task.document && task.document.exists === true;
    dlRow(source, '文档存在（document.exists）', exists ? '存在' : '缺失', exists ? 'doc-exists' : 'doc-missing');
    var conflict = task.document && task.document.statusConflict === true;
    dlRow(source, '文档状态冲突', conflict ? '是：文档状态与队列不一致，以队列为准，需人工核对' : '否');

    renderDeps(p, task);
    renderHandoff(p, task);
  }

  function renderDeps(p, task) {
    var zone = byId('detail-deps');
    while (zone.firstChild) zone.removeChild(zone.firstChild);
    var entries = dependencyEntries(task, taskById(p.snapshot));
    if (!entries.length) {
      zone.appendChild(el('p', 'dep-empty', '无直接依赖（依赖列为空或「无」）。'));
      return;
    }
    var flow = el('div', 'dep-flow');
    flow.appendChild(el('span', 'dep-current', task.id));
    flow.appendChild(el('span', 'dep-arrow', '→ 直接依赖 ' + entries.length + ' 项（仅一层，不递归展开）'));
    zone.appendChild(flow);

    var ul = el('ul', 'dep-list');
    ul.setAttribute('aria-label', '直接依赖等价列表（键盘可操作，节点可切换到同项目的依赖任务）');
    entries.forEach(function (e) {
      var li = el('li');
      if (e.resolved) {
        var btn = el('button', 'dep-node', e.id);
        btn.type = 'button';
        btn.title = '切换到任务 ' + e.id;
        btn.setAttribute('aria-label', '查看依赖任务 ' + e.id + '：' + e.label + '，' + e.stateText);
        btn.dataset.category = e.category;
        btn.addEventListener('click', function () { selectTask(e.id); });
        li.appendChild(btn);
      } else {
        li.appendChild(el('span', 'dep-missing-node', e.id));
      }
      li.appendChild(el('span', 'dep-desc', (e.resolved ? '' : '占位 · ') + e.status + ' · ' + e.label + ' · ' + e.stateText + (e.resolved ? ' · 点击切换' : '')));
      ul.appendChild(li);
    });
    zone.appendChild(ul);

    var codes = Array.isArray(task.diagnosticCodes) ? task.diagnosticCodes : [];
    if (codes.indexOf('TASK_DEP_CYCLE') >= 0) {
      zone.appendChild(el('p', 'dep-cycle-note', '依赖成环（TASK_DEP_CYCLE）：本任务与其依赖互相等待，需人工拆解；看板不递归展开。'));
    }
  }

  function copyText(text, button, noteNode, textNode) {
    var done = function (ok) {
      if (ok) {
        button.textContent = '已复制 ✓';
        setTimeout(function () { button.textContent = '复制交接短句'; }, 1600);
      } else {
        noteNode.textContent = '剪贴板不可用：请手动选中上方文本复制（已尝试自动选中）。';
        try {
          var range = document.createRange();
          range.selectNodeContents(textNode);
          var sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
        } catch (err) { /* 选中文本失败时仅提示 */ }
      }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        function () { done(true); },
        function () { done(false); },
      );
    } else {
      done(false);
    }
  }

  function renderHandoff(p, task) {
    var zone = byId('detail-handoff');
    while (zone.firstChild) zone.removeChild(zone.firstChild);
    var meta = { generatedAtText: p.generatedAtText, queuePath: p.snapshot.project.queuePath };

    var make = function (title, text) {
      var box = el('div', 'handoff-box');
      box.appendChild(el('h4', null, title));
      var row = el('div', 'handoff-row');
      var pre = el('p', 'handoff-text', text);
      row.appendChild(pre);
      var btn = el('button', 'handoff-copy', '复制交接短句');
      btn.type = 'button';
      var note = el('p', 'handoff-note', '复制后请回到对应项目，由 CLI（harness task ' + task.id + '）实时核对再领取——快照只是当时的读数。');
      btn.addEventListener('click', function () { copyText(text, btn, note, pre); });
      row.appendChild(btn);
      box.appendChild(row);
      box.appendChild(note);
      return box;
    };

    var any = false;
    if (canExecuteHandoff(task)) {
      zone.appendChild(make('执行交接（队列就绪 · 文档在位）', handoffExecuteText(p.snapshot.project.name, task, meta)));
      any = true;
    }
    if (canReviewHandoff(task)) {
      zone.appendChild(make('审查交接（待审查 · 文档在位）', handoffReviewText(p.snapshot.project.name, task, meta)));
      any = true;
    }
    if (!any) {
      zone.appendChild(el('p', 'handoff-na', handoffUnavailableReason(task)));
    }
  }

  function renderBoard() {
    var p = activeProject();
    var board = byId('board');
    byId('empty-state').hidden = !!p;
    if (!p) {
      board.hidden = true;
      return;
    }
    board.hidden = false;
    renderProjectMeta(p);
    renderNext(p);
    renderCountsAndFilters(p);
    renderTaskList(p);
    renderDetail(p);
  }

  function renderAll() {
    renderTabs();
    renderBoard();
  }

  function wire() {
    var input = byId('file-input');
    input.addEventListener('change', function () {
      var files = input.files;
      importFiles(files).then(function () {
        input.value = ''; // 允许再次选择同名文件（按导入序号独立成档）
      });
    });
    byId('filter-status').addEventListener('change', function (ev) {
      state.filter.category = ev.target.value;
      renderAll();
    });
    byId('filter-keyword').addEventListener('input', function (ev) {
      state.filter.query = ev.target.value;
      var p = activeProject();
      if (p) renderTaskList(p);
    });
    byId('filter-clear').addEventListener('click', function () {
      state.filter = { category: '', query: '' };
      renderAll();
    });
  }

  if (typeof document !== 'undefined' && byId('file-input')) {
    wire();
  }
})();
