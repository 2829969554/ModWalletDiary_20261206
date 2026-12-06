// stats.js —— 统计：选个时间范围，按名目 / 账户 / 工具看收支
(function (global) {
  'use strict';

  const PRESETS = [
    { key: 'all', label: '全部' },
    { key: '1w', label: '1周' }
  ];

  // 汇总维度：默认按款项名目
  const DIMS = [
    { key: 'name', label: '按款项名目汇总', col: '款项名目', empty: '名目' },
    { key: 'acct', label: '按交易账户汇总', col: '交易账户', empty: '账户' },
    { key: 'tool', label: '按支付工具汇总', col: '支付工具', empty: '工具' }
  ];

  const state = { mode: 'preset', preset: 'all', dim: 'name', year: '', month: '', from: '', to: '' };

  const dimOf = () => DIMS.find((x) => x.key === state.dim) || DIMS[0];

  // 当天最后一秒
  const endOfDay = (t) => new Date(t.getFullYear(), t.getMonth(), t.getDate(), 23, 59, 59);

  const fmt = (d) => `${d.getFullYear()}-${global.UI.pad(d.getMonth() + 1)}-${global.UI.pad(d.getDate())}`;

  // 当前选中的统计范围；范围还没填好返回 null
  function rangeOf() {
    const now = new Date();

    if (state.mode === 'preset') {
      const p = PRESETS.find((x) => x.key === state.preset) || PRESETS[0];
      if (p.key === '1w') {
        // 1周：本周一到本周日
        const dow = (now.getDay() + 6) % 7;
        const mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dow);
        const sun = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dow + 6);
        return { from: mon, to: endOfDay(sun), label: '本周（1周）' };
      }
      // 全部：从最早一笔账单到今天
      let min = null;
      global.DB.get().walletdiary.forEach((b) => {
        const t = global.UI.parseDate(b.wtime);
        if (t && (!min || t < min)) min = t;
      });
      if (!min) min = new Date(now.getFullYear(), now.getMonth(), 1);
      return { from: min, to: endOfDay(now), label: '全部' };
    }

    if (state.mode === 'year') {
      const yy = parseInt(state.year, 10);
      if (!yy) return null;
      return { from: new Date(yy, 0, 1), to: new Date(yy, 11, 31, 23, 59, 59), label: `${yy}年` };
    }

    if (state.mode === 'month') {
      const m = /^(\d{4})-(\d{1,2})$/.exec(state.month);
      if (!m) return null;
      const yr = +m[1], mo = +m[2];
      return { from: new Date(yr, mo - 1, 1), to: new Date(yr, mo, 0, 23, 59, 59), label: `${yr}年${mo}月` };
    }

    if (state.mode === 'range') {
      let f = global.UI.parseDate(state.from), t = global.UI.parseDate(state.to);
      if (!f || !t) return null;
      if (f > t) { const tmp = f; f = t; t = tmp; } // 起止填反了也照样算
      return { from: f, to: endOfDay(t), label: fmt(f) + ' ~ ' + fmt(t) };
    }

    return null;
  }

  // 统计一段时间内的收入和支出，仪表盘的年度/本月数字也用它
  function calcRange(from, to) {
    const r = { in: 0, out: 0 };
    global.DB.get().walletdiary.forEach((b) => {
      const t = global.UI.parseDate(b.wtime);
      if (!t || t < from || t > to) return;
      if (b.wnostat) return; // 标记「不计入收支统计」的账单不参与收支合计
      if (b.wtype === 1) r.in += Number(b.wamount) || 0;
      else r.out += Number(b.wamount) || 0;
    });
    return r;
  }

  // 账户显示：名称·类型，卡片类再带卡号后四位；同名不同类型、同名不同卡都能区分开
  function accountLabel(accid) {
    if (!accid) return '未选账户';
    const a = global.DB.get().accounts.find((x) => x.accid === accid);
    if (!a) return '账户#' + accid;
    let label = a.accname + (a.acctype ? '·' + a.acctype : '');
    const isCard = /卡/.test(String(a.acctype || '')) || /卡/.test(String(a.accname || ''));
    const uid = String(a.accuid || '').replace(/\s+/g, '');
    if (isCard && uid.length >= 4) label += '(' + uid.slice(-4) + ')';
    return label;
  }

  // 当前维度下这笔账单落在哪一组
  function groupLabel(b) {
    if (state.dim === 'acct') return accountLabel(b.wacct);
    if (state.dim === 'tool') return global.DB.gongjuName(b.wtool);
    return global.DB.mingmuName(b.wname);
  }

  // 按当前维度把范围内的账单归类
  function collectBy(range) {
    const byKey = {}; // 维度值 -> {in, out}
    const total = { in: 0, out: 0 };
    let count = 0;
    let skipped = 0; // 标记为「不计入收支统计」的笔数，只在页面上提示一下
    global.DB.get().walletdiary.forEach((b) => {
      const t = global.UI.parseDate(b.wtime);
      if (!t || t < range.from || t > range.to) return;
      if (b.wnostat) { skipped++; return; }
      const key = groupLabel(b);
      if (!byKey[key]) byKey[key] = { in: 0, out: 0 };
      const amt = Number(b.wamount) || 0;
      if (b.wtype === 1) { byKey[key].in += amt; total.in += amt; }
      else { byKey[key].out += amt; total.out += amt; }
      count++;
    });

    const rows = Object.keys(byKey).map((key) => ({
      name: key,
      in: byKey[key].in,
      out: byKey[key].out
    })).sort((a, b) => (b.out - a.out) || (b.in - a.in));

    return { rows: rows, total: total, count: count, skipped: skipped };
  }

  // 某一组的记账明细（只算参与统计的账单，和表格里的合计对得上）
  function openGroupRecords(row, range) {
    const dim = dimOf();
    const list = global.DB.get().walletdiary.filter((b) => {
      const t = global.UI.parseDate(b.wtime);
      if (!t || t < range.from || t > range.to) return false;
      if (b.wnostat) return false;
      return groupLabel(b) === row.name;
    }).sort((x, y) => String(y.wtime || '').localeCompare(String(x.wtime || '')));

    let rowsHtml = '';
    if (!list.length) {
      rowsHtml = '<div class="nm-rec" style="justify-content:center;color:var(--muted);font-size:12px">该分组暂无账单</div>';
    } else {
      list.forEach((b) => {
        const out = b.wtype !== 1;
        const sub = [];
        if (dim.key !== 'name') sub.push(global.DB.mingmuName(b.wname));
        if (dim.key !== 'acct') sub.push(b.wacct ? accountLabel(b.wacct) : '');
        if (dim.key !== 'tool') sub.push(global.DB.gongjuName(b.wtool));
        sub.push(b.wpayname, b.wnote);
        const subTxt = sub.filter((s) => s && String(s).trim()).join(' · ');
        rowsHtml += `
          <div class="nm-rec">
            <div class="nm-rec-l">
              <b>${global.UI.esc(b.wtime)}</b>
              <span class="nm-rec-t ${out ? 'out' : 'in'}">${out ? '支出' : '收入'}</span>
            </div>
            <div class="nm-rec-r ${out ? 'out' : 'in'}">${out ? '-' : '+'}${global.UI.fmtMoney(Number(b.wamount) || 0)}</div>
            <div class="nm-rec-sub">${global.UI.esc(subTxt || '—')}</div>
          </div>`;
      });
    }

    const body = `
      <div class="nm-sum">
        <span>共 <b>${list.length}</b> 笔</span>
        <span>支出 <b class="c-red">¥${global.UI.fmtMoney(row.out)}</b></span>
        <span>收入 <b class="c-green">¥${global.UI.fmtMoney(row.in)}</b></span>
      </div>
      <div style="font-size:11.5px;color:var(--muted);margin:-2px 0 10px">${global.UI.esc(dim.label)} · ${global.UI.esc(range.label)}</div>
      <div class="nm-rec-list">${rowsHtml}</div>
      <button class="btn-ghost nm-close">关闭</button>
    `;

    global.UI.modal({ title: '「' + row.name + '」的记账记录', body: body, buttons: false, maskClose: true });
    const m = document.getElementById('modal');
    if (m) m.classList.add('modal-list');
    const closeBtn = document.querySelector('#modal .nm-close');
    if (closeBtn) closeBtn.addEventListener('click', () => global.UI.closeModal());
  }

  // 打印账单：新开页签输出 A4 对账单（每页独立表头 / 页脚 / 页码，字段中英双语）
  // 签名：应用内置 ECDSA P-256 私钥，对「范围内全部账单」规范化后的 SHA-256 做签名，取 Base64
  const PRINT_PKCS8 = 'MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgr36Al/nDm6llOcO7GZkUZ91ilbP0Qvv916iRcKuBCJ+hRANCAAScDAJG2/TrgW8L8pFUfBINLeLrKvcaJc4WD1WKqdEsGthAmPqJau5jr4XH9mRlgdUcejGo6OY+JPSeACh01KNA';
  // 与之配对的公钥（SPKI / Base64），仅用于「账单验签」，可公开分发
  const PRINT_SPKI = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEnAwCRtv064FvC/KRVHwSDS3i6yr3GiXOFg9ViqnRLBrYQJj6iWruY6+Fx/ZkZYHVHHoxqOjmPiT0ngAodNSjQA==';

  // base64 -> Uint8Array
  function b64Bytes(b64) {
    const raw = global.atob(b64);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function toB64(buf) {
    const bytes = new Uint8Array(buf);
    let raw = '';
    for (let i = 0; i < bytes.length; i++) raw += String.fromCharCode(bytes[i]);
    return global.btoa(raw);
  }

  // 范围内全部账单的规范化串（按 wid 升序，字段顺序固定），签名对象就是它
  function canonicalOf(bills) {
    const rows = bills.slice().sort((a, b) => (Number(a.wid) || 0) - (Number(b.wid) || 0)).map((b) => [
      Number(b.wid) || 0,
      String(b.wtime || ''),
      Number(b.wtype) || 0,
      (Number(b.Wmoney != null ? b.Wmoney : b.wamount) || 0).toFixed(2),
      Number(b.wname) || 0,
      Number(b.wtool) || 0,
      Number(b.wacct) || 0,
      Number(b.wqtype) || 0,
      String(b.wpayname || ''),
      String(b.wnote || ''),
      b.wnostat ? 1 : 0,
      b.wnoacct ? 1 : 0
    ]);
    return JSON.stringify(rows);
  }

  // 用内置私钥签名，返回小写 HEX；环境不支持 WebCrypto 时返回空串
  async function signBills(bills) {
    const subtle = global.crypto && global.crypto.subtle;
    if (!subtle) return '';
    const key = await subtle.importKey('pkcs8', b64Bytes(PRINT_PKCS8), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const data = new TextEncoder().encode(canonicalOf(bills));
    const sig = await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, data);
    return toB64(sig);
  }

  // 打印页面共用样式（A4：210×297mm，一页一个 .sheet，表头与页脚各自独立）
  const PRINT_CSS = `
  @page { size: A4 portrait; margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #fff; }
  body {
    color: #111; font-family: "等线", DengXian, "Microsoft YaHei", "PingFang SC", sans-serif;
    font-size: 10.5pt; line-height: 1.3;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .sheet { width: 210mm; height: 296.8mm; position: relative; overflow: hidden;
           page-break-after: always; background: #fff; }
  .sheet:last-child { page-break-after: auto; }
  .content { position: absolute; top: 12mm; left: 10mm; right: 10mm; bottom: 16mm; }
  .foot { position: absolute; left: 10mm; right: 10mm; bottom: 9mm; display: flex;
          justify-content: space-between; align-items: flex-end; font-size: 8.5pt; color: #555; }
  .foot .en { display: inline; font-family: ui-monospace, "Cascadia Mono", Consolas, "Courier New", monospace;
              font-size: calc(1em - 2pt); }
  .foot .pg { font-family: ui-monospace, "Cascadia Mono", Consolas, "Courier New", monospace; font-size: 9.5pt; color: #111; }
  .en { display: block; font-family: ui-monospace, "Cascadia Mono", Consolas, "Courier New", monospace;
        font-size: calc(1em - 2pt); color: #555; line-height: 1.2; letter-spacing: 0; }
  /* 首页页头 */
  .doc-head { padding: 0 0 4mm; }
  .brand { display: flex; align-items: center; justify-content: center; gap: 3.5mm; }
  .brand .mark { width: 12mm; height: 12mm; flex: 0 0 auto; }
  .brand h1 { margin: 0; font-size: 17pt; font-weight: 700; letter-spacing: 1.5px; }
  .brand .sub { margin-top: 1.2mm; font-family: ui-monospace, "Cascadia Mono", Consolas, "Courier New", monospace;
                font-size: 10pt; color: #333; letter-spacing: .6px; }
  .rule { border-top: 1pt solid #111; margin: 3mm 0 3mm; }
  .meta { display: flex; flex-wrap: wrap; gap: 1.6mm 8mm; font-size: 9pt; }
  .meta .en { display: inline; font-size: calc(1em - 2pt); }
  .meta b { font-weight: 600; }
  .meta .wide { flex: 0 0 100%; }
  .hex { font-family: ui-monospace, "Cascadia Mono", Consolas, "Courier New", monospace;
         font-size: 7.5pt; font-weight: 400; word-break: break-all; color: #222; letter-spacing: 0; }
  /* 明细表 */
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  th {
    border-top: 1pt solid #111; border-bottom: .8pt solid #111; background: #f3f3f3;
    padding: 1.8mm 1mm; text-align: left; font-size: 9pt; font-weight: 700;
  }
  th .en { font-weight: 400; }
  td { border-bottom: .4pt solid #cfcfcf; padding: 1.4mm 1mm; vertical-align: top; font-size: 9pt; }
  td.num, th.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  td.c { text-align: center; color: #666; }
  td.amt.in { color: #0f7a4d; }
  td.amt.out { color: #b3261e; }
  .tm { display: block; font-family: ui-monospace, "Cascadia Mono", Consolas, "Courier New", monospace;
        font-size: calc(1em - 2pt); color: #555; }
  .note { font-size: 8pt; color: #333; word-break: break-word; }
  .ex { display: block; font-size: 7.5pt; color: #a15c00; }
  .ex .en { display: inline; font-size: 1em; margin-left: .5mm; }
  .empty { text-align: center; color: #777; padding: 8mm 0; }
  /* 只用于量高度的隐藏页 */
  .measure { position: absolute; left: -9999px; top: 0; visibility: hidden; }
  .toolbar { position: fixed; top: 72px; left: 12px; z-index: 2147483000; display: flex; gap: 8px; }
  .toolbar button {
    font-family: inherit; font-size: 13px; padding: 7px 14px; border-radius: 8px;
    border: 1px solid #c9ccd6; background: #fff; cursor: pointer;
    box-shadow: 0 2px 10px rgba(0, 0, 0, .22);
  }
  .toolbar button.main { background: #4f46e5; border-color: #4f46e5; color: #fff; }
  @media screen {
    body { background: #5a5f6a; padding: 24px 0; }
    .sheet { margin: 0 auto 24px; box-shadow: 0 3px 14px rgba(0, 0, 0, .45); }
  }
  @media print {
    body { background: #fff; padding: 0; }
    .sheet { margin: 0; box-shadow: none; }
    .toolbar { display: none !important; visibility: hidden !important; }
  }
  /* 数据附录 Data Appendix：纯白文字，肉眼不可见；载荷为 Base64，定宽切行便于文本提取 */
  .apx-id, .apx { font-family: ui-monospace, "Cascadia Mono", Consolas, "Courier New", monospace; font-size: 3.5pt; line-height: 1.4mm; color: #fff; letter-spacing: 0; }
  .apx-id { margin-bottom: 0.6mm; }
  .apx { white-space: pre; }
  @media print { .apx-id, .apx { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`;

  const PRINT_TH = `
    <colgroup>
      <col style="width:3.5%"><col style="width:11%"><col style="width:7.5%"><col style="width:12%">
      <col style="width:9.5%"><col style="width:15%"><col style="width:6%"><col style="width:12%">
      <col style="width:10.5%"><col style="width:13%">
    </colgroup>
    <thead>
      <tr>
        <th class="num c">序号<span class="en">No.</span></th>
        <th>日期<span class="en">Date</span></th>
        <th>类型<span class="en">Type</span></th>
        <th>款项名目<span class="en">Category</span></th>
        <th>支付工具<span class="en">Payment Tool</span></th>
        <th>交易账户<span class="en">Account</span></th>
        <th>路径<span class="en">Channel</span></th>
        <th>商户<span class="en">Merchant</span></th>
        <th class="num">金额<span class="en">Amount</span></th>
        <th>备注<span class="en">Note</span></th>
      </tr>
    </thead>`;

  async function openPrint() {
    const range = rangeOf();
    if (!range) { global.UI.toast('请先选择统计范围', 'err'); return; }

    const esc = global.UI.esc;
    const money = global.UI.fmtMoney;
    const bills = global.DB.get().walletdiary.filter((b) => {
      const t = global.UI.parseDate(b.wtime);
      return t && t >= range.from && t <= range.to;
    }).sort((a, b) => String(b.wtime || '').localeCompare(String(a.wtime || '')));

    const stat = global.Stats.calcRange(range.from, range.to);
    const skipped = bills.filter((b) => b.wnostat).length;
    const now = new Date();
    const nowTxt = `${now.getFullYear()}-${global.UI.pad(now.getMonth() + 1)}-${global.UI.pad(now.getDate())} ${global.UI.pad(now.getHours())}:${global.UI.pad(now.getMinutes())}`;

    // 签名（失败不阻塞打印）
    let sig = '';
    try { sig = await signBills(bills); } catch (e) { sig = ''; }

    const rowHtml = bills.map((b, i) => {
      const isIn = b.wtype === 1;
      const typeCell = (isIn ? '收入<span class="en">Income</span>' : '支出<span class="en">Expense</span>')
        + (b.wnostat ? '<span class="ex">不计入<span class="en">Excluded</span></span>' : '');
      const acct = accountLabel(b.wacct) || '—';
      return `<tr>
        <td class="c num">${i + 1}</td>
        <td class="num">${esc((b.wtime || '').split(' ')[0])}<span class="tm">${esc((b.wtime || '').split(' ')[1] || '')}</span></td>
        <td>${typeCell}</td>
        <td>${esc(global.DB.mingmuName(b.wname))}</td>
        <td>${esc(global.DB.gongjuName(b.wtool))}</td>
        <td>${esc(acct).replace(/·/g, '·<wbr>')}</td>
        <td>${b.wqtype === 1 ? '线上<span class="en">Online</span>' : '线下<span class="en">Offline</span>'}</td>
        <td>${esc(b.wpayname || '—')}</td>
        <td class="num amt ${isIn ? 'in' : 'out'}">${isIn ? '+' : '-'}${money(Number(b.wamount) || 0)}</td>
        <td class="note">${esc(b.wnote || '')}</td>
      </tr>`;
    });

    // 统计范围的中英对照（打印件里与其它字段保持一致的双语呈现）
    let rangeEn = '';
    if (state.mode === 'preset') rangeEn = state.preset === '1w' ? 'This week' : 'All';
    else if (state.mode === 'year') rangeEn = 'Year ' + state.year;
    else if (state.mode === 'month') {
      const mm = /^(\d{4})-(\d{1,2})$/.exec(state.month);
      rangeEn = mm ? mm[1] + '-' + global.UI.pad(+mm[2]) : '';
    } else rangeEn = 'Custom';

    const headHtml = `
      <div class="brand">
        <svg class="mark" viewBox="0 0 48 48" aria-hidden="true">
          <rect width="48" height="48" rx="12" fill="#6366f1"/>
          <path d="M12 17a4 4 0 0 1 4-4h16a4 4 0 0 1 4 4v14a4 4 0 0 1-4 4H16a4 4 0 0 1-4-4z" fill="#fff"/>
          <path d="M32 22h6v6h-6a3 3 0 0 1 0-6z" fill="#a5b4fc"/>
        </svg>
        <div>
          <h1>钱包日记交易对账单</h1>
          <div class="sub">ModWalletDiary Transaction Statement</div>
        </div>
      </div>
      <div class="rule"></div>
      <div class="meta">
        <div>统计范围 <span class="en">Range</span>：<b>${esc(range.label)}${rangeEn ? ` <span class="en">${esc(rangeEn)}</span>` : ""}</b></div>
        <div>账单笔数 <span class="en">Bills</span>：<b>${bills.length}</b></div>
        <div>导出时间 <span class="en">Exported</span>：<b>${nowTxt}</b></div>
        <div class="wide">校验码 <span class="en">Signature</span>：<b class="hex">${sig || '—（当前环境不支持 WebCrypto，无法签名）'}</b></div>
      </div>
      <div class="meta" style="margin-top:1.6mm">
        <div>总收入 <span class="en">Total Income</span>：<b>¥${money(stat.in)}</b></div>
        <div>总支出 <span class="en">Total Expense</span>：<b>¥${money(stat.out)}</b></div>
        <div>结余 <span class="en">Balance</span>：<b>¥${money(stat.in - stat.out)}</b></div>
        ${skipped ? `<div>未计入 <span class="en">Excluded</span>：<b>${skipped} 笔</b></div>` : ''}
      </div>`;
const isPlus = !!(global.plus && global.plus.runtime) || /Html5Plus|StreamApp/i.test(navigator.userAgent);

    const shell = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<title>钱包日记交易对账单 ModWalletDiary Transaction Statement · ${esc(range.label)}</title>
<style>${PRINT_CSS}</style>
</head>
<body>
<div class="toolbar">
    <button class="main" onclick="window.print()">打印 / Print</button>
    <button onclick="window.close()">关闭 / Close</button>
  </div>
  <div id="shots"></div>
</body>
</html>`;

// 安卓 H5+ / 5+App 里 window.open 与 window.print 都不可用：
    // 改用屏幕外的 iframe 做渲染与测量，渲染完把整页 HTML 写成文件，交给系统浏览器打印 / 另存 PDF
    let doc;
    let frame = null;
    if (isPlus) {
      frame = document.createElement('iframe');
      // 不能用 display:none，否则没有布局，下面量出来的高度全是 0
      frame.style.cssText = 'position:absolute;left:-99999px;top:0;width:794px;height:1123px;border:0';
      document.body.appendChild(frame);
      doc = frame.contentDocument || frame.contentWindow.document;
      doc.open();
      doc.write(shell);
      doc.close();
    } else {
      const w = global.open('', '_blank');
      if (!w) { global.UI.toast('浏览器拦截了新窗口，请允许弹出窗口后重试', 'err'); return; }
      w.document.open();
      w.document.write(shell);
      w.document.close();
      doc = w.document;
    }



    // 逐行量高，按 A4 可用高度切页（首页多一个页头）
    const ghost = doc.createElement('div');
    ghost.className = 'sheet measure';
    ghost.innerHTML = `<div class="content"><div class="head"></div><table>${PRINT_TH}<tbody></tbody></table></div>`;
    doc.body.appendChild(ghost);

    const contentEl = ghost.querySelector('.content');
    const headEl = ghost.querySelector('.head');
    const tableEl = ghost.querySelector('table');
    const bodyEl = ghost.querySelector('tbody');
    const contentH = contentEl.clientHeight;

    headEl.innerHTML = headHtml;
    const headH = headEl.getBoundingClientRect().height;
    const capFirst = contentH - headH - 3;

    const pages = [];
    let cur = [];
    let cap = capFirst;

    if (!rowHtml.length) {
      pages.push([]);
    } else {
      for (let i = 0; i < rowHtml.length; i++) {
        bodyEl.insertAdjacentHTML('beforeend', rowHtml[i]);
        if (tableEl.getBoundingClientRect().height > cap) {
          bodyEl.removeChild(bodyEl.lastElementChild);
          pages.push(cur);
          cur = [];
          cap = contentH - 3;
          bodyEl.innerHTML = '';
          bodyEl.insertAdjacentHTML('beforeend', rowHtml[i]);
        }
        cur.push(rowHtml[i]);
      }
      if (cur.length) pages.push(cur);
    }

    // ---- 数据附录 Data Appendix ----
    // 把本范围全部账单打成一份可校验载荷，用纯白字排在正文之后，肉眼不可见、纸上为空白页。
    // 载荷（Base64 解码后是 UTF-8 文本）格式：
    //   MWD-APX2
    //   META\t范围\t笔数\t导出时间\t总收入\t总支出\t结余
    //   PAY<商户名 0>\x01<商户名 1>...       商户字典，正文行里只存序号
    //   CNT<行数>
    //   wid\t时间\t类型\t金额\t名目\t工具\t账户\t渠道\t商户序号\t备注\t未计入\t无账户
    // 验签：META 与首页逐项比对；数据行按 wid 升序还原成 canonicalOf() 的同一套 12 字段数组
    //       → JSON.stringify → SHA-256 → 用页头「校验码 Signature」所对应的内置公钥验 ECDSA P-256 签名
    const apxText = (function () {
      const pays = [];
      const clean = (v) => String(v == null ? '' : v).replace(/[\t\r\n\u0001]/g, ' ').trim();
      const pid = (v) => { const i = pays.indexOf(v); if (i >= 0) return i; pays.push(v); return pays.length - 1; };
      const lines = bills.slice().sort((a, b) => (Number(a.wid) || 0) - (Number(b.wid) || 0)).map((b) => [
        Number(b.wid) || 0,
        clean(b.wtime),
        Number(b.wtype) || 0,
        (Number(b.Wmoney != null ? b.Wmoney : b.wamount) || 0).toFixed(2),
        Number(b.wname) || 0,
        Number(b.wtool) || 0,
        Number(b.wacct) || 0,
        Number(b.wqtype) || 0,
        pid(clean(b.wpayname)),
        clean(b.wnote),
        b.wnostat ? 1 : 0,
        b.wnoacct ? 1 : 0
      ].join('\t'));
      // META：范围 / 笔数 / 导出时间 / 总收入 / 总支出 / 结余，验签时逐项与首页文字比对
      const meta = ['META', clean(range.label), String(bills.length), nowTxt,
        (Number(stat.in) || 0).toFixed(2), (Number(stat.out) || 0).toFixed(2),
        ((Number(stat.in) || 0) - (Number(stat.out) || 0)).toFixed(2)].join('\t');
      return ['MWD-APX2', meta, 'PAY' + pays.join('\u0001'), 'CNT' + lines.length].concat(lines).join('\n');
    })();
    const apxB64 = toB64(new TextEncoder().encode(apxText));

    // 3.5pt 等宽在 A4 内容区（190×268.8mm）上的容量；纯机器可读，不追求可读性
    const APX_COLS = 232;
    const APX_ROWS = 188;
    const APX_CAP = APX_COLS * APX_ROWS;
    const apxChunks = [];
    if (bills.length) {
      for (let i = 0; i < apxB64.length; i += APX_CAP) apxChunks.push(apxB64.slice(i, i + APX_CAP));
    }

    // 页码只统计正文章节，数据附录不参与编号
    const total = pages.length;
    // 附录页不带标题、页脚与页码，整页只有纯白文字的载荷，人眼看到的就是一张白纸
    const apxHtml = apxChunks.map((chunk, k) => `
  <div class="sheet">
    <div class="content">
      <div class="apx-id">#MWD-APX2|${k + 1}/${apxChunks.length}|${apxB64.length}#</div>
      <div class="apx">${chunk.match(new RegExp('.{1,' + APX_COLS + '}', 'g')).join('\n')}</div>
      <div class="apx-id">#END#</div>
    </div>
  </div>`).join('');

    const sheets = pages.map((rows, idx) => `
  <div class="sheet">
    <div class="content">
      ${idx === 0 ? `<div class="head">${headHtml}</div>` : ''}
      <table>${PRINT_TH}<tbody>${rows.length ? rows.join('') : '<tr><td colspan="10" class="empty">该范围内暂无账单<span class="en">No records in this range</span></td></tr>'}</tbody></table>
    </div>
    <div class="foot">
      <span>钱包日记对账单 · <span class="en">ModWalletDiary e-Statement</span></span>
      <span class="pg">${idx + 1} / ${total}</span>
    </div>
  </div>`).join('');

    doc.getElementById('shots').innerHTML = sheets + apxHtml;
    doc.body.removeChild(ghost);

    // ---- 安卓 App：把对账单写成 HTML 文件，交给系统浏览器打开后打印 / 另存为 PDF ----
    if (isPlus) {
      const dropFrame = function () {
        if (frame && frame.parentNode) frame.parentNode.removeChild(frame);
        frame = null;
      };
      const fail = function (msg) {
        dropFrame();
        global.UI.toast(msg, 'err');
      };
      if (!(global.plus && global.plus.io)) { fail('plus 尚未就绪，请稍后重试'); return; }

      // 浏览器里的标签页自带关闭，去掉「关闭」按钮，只留打印
      const html = ('<!DOCTYPE html>' + doc.documentElement.outerHTML)
        .replace(/<button[^>]*window\.close\(\)[^>]*>[\s\S]*?<\/button>/, '');
      const stamp = String(nowTxt || '').replace(/[^\d]/g, '').slice(0, 12) || String(Date.now());
      const name = '对账单_' + stamp + '.html';

      global.plus.io.resolveLocalFileSystemURL('_downloads/', function (entry) {
        entry.getFile(name, { create: true }, function (fe) {
          fe.createWriter(function (writer) {
            writer.onwrite = function () {
              const path = global.plus.io.convertLocalFileSystemURL(fe.fullPath);
              dropFrame();
              try {
                // 弹系统应用选择器：选浏览器打开，页内「打印 / Print」可用
                global.plus.runtime.openFile(path);
              } catch (e) {
                // 部分机型无法直接打开，退回到系统分享，由用户选浏览器或 WPS
                global.plus.share.sendWithSystem({ type: 'file', content: '', filePaths: [path] });
              }
            };
            writer.onerror = function (e) { fail('写入失败：' + (e && e.message ? e.message : '')); };
            writer.write(html);
          }, function (e) { fail('打开文件失败：' + (e && e.message ? e.message : '')); });
        }, function (e) { fail('创建文件失败：' + (e && e.message ? e.message : '')); });
      }, function () {
        fail('下载目录不可写，请检查应用的存储权限');
      });
    }
  }

  // ---- 账单验签：选一份对账单 PDF → 拆出数据附录 → 与首页逐项比对 → 验 ECDSA 签名 ----
  async function verifyPdfFile(file) {
    const lib = global.pdfjsLib;
    if (!lib) throw new Error('没有加载 PDF 解析库（lib/pdf.min.js）');
    if (!file) throw new Error('没有选中文件');

    const data = new Uint8Array(await file.arrayBuffer());
    const pdf = await lib.getDocument({ data, isEvalSupported: false }).promise;
    const texts = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      texts.push(tc.items.map((it) => it.str || '').join(''));
    }

    const norm = (s) => String(s || '').replace(/[\s\u00a0\u3000]/g, '');
    const head = texts[0] || '';
    const pms = Array.from(head.matchAll(/(\d+)\s*\/\s*(\d+)/g));
    if (!pms.length) throw new Error('首页没有读到页码（形如 1 / 18），可能不是本软件导出的对账单');

    const bodyPages = Number(pms[pms.length - 1][2]) || 0;
    if (!bodyPages) throw new Error('首页页码解析失败');
    const apxPages = pdf.numPages - bodyPages;

    const res = {
      file: file.name, pageCount: pdf.numPages, bodyPages, apxPages,
      rows: 0, checks: [], sig: '', verify: false, ok: false, note: ''
    };
    if (apxPages < 1) { res.note = '总页数不大于正文页数，没有数据附录可校验'; return res; }

    // 附录页整页只有载荷：从 #MWD-APX2|k/n|len# 到 #END# 之间全是 Base64
    let payload = '';
    texts.slice(bodyPages).forEach((t) => {
      const m = t.match(/#MWD-APX2\|\d+\/\d+\|\d+#([\s\S]*?)#END#/);
      if (m) payload += m[1];
    });
    payload = payload.replace(/[^A-Za-z0-9+/=]/g, '');
    if (!payload) { res.note = '附录页里没有找到可识别的载荷标记（#MWD-APX2 … #END#）'; return res; }

    const raw = global.atob(payload);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    const lines = new TextDecoder().decode(bytes).split('\n');
    if (lines[0] !== 'MWD-APX2') { res.note = '附录格式不认识：' + String(lines[0]).slice(0, 24); return res; }

    const meta = String(lines[1] || '').replace(/^META\t/, '').split('\t'); // 范围 笔数 时间 收入 支出 结余
    const pays = String(lines[2] || '').replace(/^PAY/, '').split('\u0001');
    const cnt = Number(String(lines[3] || '').replace(/^CNT/, '')) || 0;
    const rows = lines.slice(4).map((l) => {
      const f = l.split('\t');
      return [
        Number(f[0]) || 0, f[1] || '', Number(f[2]) || 0, f[3] || '',
        Number(f[4]) || 0, Number(f[5]) || 0, Number(f[6]) || 0, Number(f[7]) || 0,
        pays[Number(f[8])] || '', f[9] || '', Number(f[10]) || 0, Number(f[11]) || 0
      ];
    });
    res.rows = rows.length;
    res.bills = rows;

    const money = global.UI.fmtMoney;
    const hn = norm(head);
    const push = (name, value, ok) => res.checks.push({ name, value, ok: !!ok });

    push('统计范围 Range', meta[0] || '', hn.includes(norm('统计范围 Range：' + (meta[0] || ''))));
    push('账单笔数 Bills', meta[1] || '', rows.length === cnt && rows.length === Number(meta[1]) && hn.includes(norm('账单笔数 Bills：' + meta[1])));
    push('导出时间 Exported', meta[2] || '', hn.includes(norm('导出时间 Exported：' + (meta[2] || ''))));
    push('总收入 Total Income', '¥' + money(meta[3]), hn.includes(norm('总收入 Total Income：¥' + money(meta[3]))));
    push('总支出 Total Expense', '¥' + money(meta[4]), hn.includes(norm('总支出 Total Expense：¥' + money(meta[4]))));
    push('结余 Balance', '¥' + money(meta[5]), hn.includes(norm('结余 Balance：¥' + money(meta[5]))));

    const sm = hn.match(/Signature[:：]([A-Za-z0-9+/=]{40,})/);
    res.sig = sm ? sm[1] : '';

    const subtle = global.crypto && global.crypto.subtle;
    if (!res.sig) res.note = '首页没有读到校验码 Signature';
    else if (!subtle) res.note = '当前环境不支持 WebCrypto，无法验签';
    else {
      try {
        const key = await subtle.importKey('spki', b64Bytes(PRINT_SPKI), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
        res.verify = await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key,
          b64Bytes(res.sig), new TextEncoder().encode(JSON.stringify(rows)));
      } catch (e) {
        res.note = '签名解析或验签出错：' + (e && e.message ? e.message : e);
      }
    }
    res.ok = res.verify && res.checks.every((c) => c.ok);
    return res;
  }

  function showVerifyResult(res) {
    const esc = global.UI.esc;
    const line = '#e5e7eb';
    const rowsHtml = res.checks.map((c) => `<tr>
        <td style="padding:6px 4px;border-bottom:1px solid ${line}">${esc(c.name)}</td>
        <td style="padding:6px 4px;border-bottom:1px solid ${line}">${esc(c.value)}</td>
        <td style="padding:6px 4px;border-bottom:1px solid ${line};color:${c.ok ? '#16a34a' : '#dc2626'}">${c.ok ? '一致' : '不一致'}</td>
      </tr>`).join('');
    const body = `
      <div style="font-size:15px;font-weight:600;margin-bottom:10px;color:${res.ok ? '#16a34a' : '#dc2626'}">
        ${res.ok ? '验证通过 · 首页数字与附录数据一致，签名有效' : '验证未通过'}
      </div>
      <div style="margin-bottom:10px;line-height:1.9;font-size:13px">
        文件 ${esc(res.file)}<br>
        PDF 总页数 <b>${res.pageCount}</b> 页，首页页码标注正文 <b>${res.bodyPages}</b> 页，数据附录 <b>${res.apxPages}</b> 页，附录内 <b>${res.rows}</b> 条账单
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:13px">
        <thead><tr>
          <th style="text-align:left;padding:6px 4px;border-bottom:1px solid ${line}">项目</th>
          <th style="text-align:left;padding:6px 4px;border-bottom:1px solid ${line}">附录记载</th>
          <th style="text-align:left;padding:6px 4px;border-bottom:1px solid ${line}">比对首页</th>
        </tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <div style="margin-top:10px;line-height:1.9;font-size:13px">
        签名验证：<b style="color:${res.verify ? '#16a34a' : '#dc2626'}">${res.verify ? '通过' : '未通过'}</b>
        ${res.sig ? `<div style="font-size:11px;color:#6b7280;word-break:break-all;margin-top:2px">${esc(res.sig)}</div>` : ''}
      </div>
      ${res.note ? `<div style="margin-top:8px;font-size:13px;color:#b45309">${esc(res.note)}</div>` : ''}`;
    global.UI.modal({ title: '账单验签', body, buttons: false });
  }

  // 附录里每行是 12 个字段的定长数组，这里还原成账本认识的账单对象（供 PDF 对账单导入）
  function rowsToBills(rows) {
    return (rows || []).map(function (f) {
      const wtime = String(f[1] || '');
      const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(wtime);
      const money = Number(f[3]) || 0;
      return {
        wtime: wtime,
        wyear: m ? Number(m[1]) : 0,
        wmon: m ? Number(m[2]) : 0,
        wday: m ? Number(m[3]) : 0,
        Wmoney: money.toFixed(2),
        wamount: money,
        wtype: Number(f[2]) || 0,
        wname: Number(f[4]) || 0,
        wtool: Number(f[5]) || 0,
        wacct: Number(f[6]) || 0,
        wqtype: Number(f[7]) || 0,
        wpayname: String(f[8] || ''),
        wnote: String(f[9] || ''),
        wnostat: Number(f[10]) ? 1 : 0,
        wnoacct: Number(f[11]) ? 1 : 0
      };
    });
  }

  // 安卓：跳到本应用的系统权限页，供用户打开被关掉的「文件和文档」
  function openAppPermSetting() {
    try {
      const android = global.plus.android;
      const main = android.runtimeMainActivity();
      const Intent = android.importClass('android.content.Intent');
      const Settings = android.importClass('android.provider.Settings');
      const Uri = android.importClass('android.net.Uri');
      const intent = new Intent();
      intent.setAction(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
      intent.setData(Uri.parse('package:' + main.getPackageName()));
      main.startActivity(intent);
    } catch (e) {
      global.UI.toast('请到 系统设置 → 应用 → 钱包日记 → 权限 打开文件和文档', 'err');
    }
  }

  // 「文件和文档」关闭时系统既不弹框也不报错，只能靠没拿到文件反过来判断
  function showPermGuide() {
    global.UI.modal({
      title: '没能打开文件选择器',
      body: '<div style="font-size:13px;line-height:1.8">系统没有弹出选择文件的窗口，通常是「<b>文件和文档</b>」权限被关掉了。<br><br>到 <b>系统设置 → 应用 → 钱包日记 → 权限</b> 里打开它，回来再点一次即可。</div>',
      cancelText: '知道了',
      okText: '去设置',
      onOk: function () { openAppPermSetting(); }
    });
  }

  function verifyBill() {
    const esc = global.UI.esc;
    if (!global.pdfjsLib) { global.UI.toast('缺少 lib/pdf.min.js，无法解析 PDF', 'err'); return; }
    const isPlus = !!(global.plus && global.plus.runtime) || /Html5Plus|StreamApp/i.test(navigator.userAgent);
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/pdf,.pdf';
    input.style.display = 'none';
    document.body.appendChild(input);
    let picked = false;
    input.addEventListener('change', async () => {
      picked = true;
      const f = input.files && input.files[0];
      if (!f) { input.remove(); return; }
      global.UI.toast('正在解析 ' + f.name + ' …');
      try {
        showVerifyResult(await verifyPdfFile(f));
      } catch (e) {
        global.UI.modal({ title: '账单验签', body: `<div style="color:#dc2626;font-size:13px">${esc(String(e && e.message ? e.message : e))}</div>`, buttons: false });
      } finally {
        input.remove();
      }
    });
    input.click();
    // 只在 App 里补这层兜底：9 秒内没拿到任何文件，说明选择器根本没被拉起
    if (isPlus) {
      setTimeout(function () { if (!picked) showPermGuide(); }, 9000);
    }
  }

  function render() {
    const el = document.getElementById('page-stats');

    el.innerHTML = `
      <div class="card">
        <div class="card-title"><span class="bar"></span>统计范围</div>
        <div class="chip-row" id="stats-chips">
          ${PRESETS.map((p) => `<button class="chip${state.mode === 'preset' && state.preset === p.key ? ' on' : ''}" data-mode="preset" data-key="${p.key}">${p.label}</button>`).join('')}
          <button class="chip${state.mode === 'year' ? ' on' : ''}" data-mode="year">指定年</button>
          <button class="chip${state.mode === 'month' ? ' on' : ''}" data-mode="month">指定月份</button>
          <button class="chip${state.mode === 'range' ? ' on' : ''}" data-mode="range">指定范围</button>
          <button id="stats-verify" class="btn-ghost" style="margin-left:auto;height:32px;padding:0 14px">账单验签</button>
          <button id="stats-print" class="btn-ghost" style="height:32px;padding:0 14px">打印账单</button>
        </div>
        <div style="margin-top:12px" id="stats-picker"></div>
      </div>
      <div id="stats-result"></div>`;

    el.querySelectorAll('#stats-chips .chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        state.mode = chip.dataset.mode;
        if (state.mode === 'preset') state.preset = chip.dataset.key;
        render();
      });
    });
    el.querySelector('#stats-print').addEventListener('click', openPrint);
    el.querySelector('#stats-verify').addEventListener('click', verifyBill);

    renderPicker(el);
    renderResult(el);
  }

  // 范围选择的那一块：指定年 / 指定月份 / 自己划起止
  function renderPicker(el) {
    const picker = el.querySelector('#stats-picker');
    if (state.mode === 'preset') { picker.hidden = true; return; }
    picker.hidden = false;

    if (state.mode === 'year') {
      // 默认当前年份，点进来就立刻出数据
      if (!state.year) state.year = String(new Date().getFullYear());
      picker.innerHTML = `
        <div class="field" style="max-width:260px;margin-bottom:0">
          <label>选择年份</label>
          <input type="number" id="stats-year" min="2000" max="2100" step="1" value="${state.year}">
        </div>`;
      picker.querySelector('#stats-year').addEventListener('change', (e) => {
        state.year = e.target.value;
        renderResult(el);
      });
      return;
    }

    if (state.mode === 'month') {
      if (!state.month) state.month = global.UI.today().slice(0, 7);
      picker.innerHTML = `
        <div class="field" style="max-width:260px;margin-bottom:0">
          <label>选择月份</label>
          <input type="month" id="stats-month" value="${state.month}">
        </div>`;
      picker.querySelector('#stats-month').addEventListener('change', (e) => {
        state.month = e.target.value;
        renderResult(el);
      });
      return;
    }

    const now = new Date();
    if (!state.from) state.from = fmt(new Date(now.getFullYear(), now.getMonth() - 2, 1));
    if (!state.to) state.to = fmt(new Date(now.getFullYear(), now.getMonth() + 1, 0));

    picker.innerHTML = `
      <div class="field" style="max-width:460px;margin-bottom:0">
        <label>起始日期 至 最终日期</label>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <input type="date" id="stats-from" style="flex:1;min-width:130px" value="${state.from}">
          <span style="color:var(--muted)">至</span>
          <input type="date" id="stats-to" style="flex:1;min-width:130px" value="${state.to}">
        </div>
      </div>`;
    picker.querySelector('#stats-from').addEventListener('change', (e) => {
      state.from = e.target.value;
      renderResult(el);
    });
    picker.querySelector('#stats-to').addEventListener('change', (e) => {
      state.to = e.target.value;
      renderResult(el);
    });
  }

  function renderResult(el) {
    const box = el.querySelector('#stats-result');
    const range = rangeOf();
    if (!range) {
      box.innerHTML = '<div class="card empty-tip">请选择统计范围</div>';
      return;
    }

    const sum = collectBy(range);
    const dim = dimOf();
    const rows = sum.rows;
    const maxOut = Math.max.apply(null, rows.map((r) => r.out).concat([0.01]));
    const net = sum.total.in - sum.total.out;

    const trs = rows.map((r) => {
      const pct = sum.total.out > 0 ? (r.out / sum.total.out * 100) : 0;
      return `
        <tr>
          <td><span class="cell-flex"><span class="row-logo" data-nm="${global.UI.esc(r.name)}"></span>${global.UI.esc(r.name)}</span></td>
          <td class="num c-red" style="text-align:right">¥ ${global.UI.fmtMoney(r.out)}</td>
          <td class="num c-green" style="text-align:right">¥ ${global.UI.fmtMoney(r.in)}</td>
          <td class="st-pct"><div class="progress-row" style="margin:0"><div class="pr-track"><div class="pr-fill" style="width:${r.out / maxOut * 100}%"></div></div><div class="pr-val">${pct.toFixed(1)}%</div></div></td>
        </tr>`;
    }).join('');

    box.innerHTML = `
      <div class="stat-sums">
        <div class="stat-sum ss-in"><div class="ss-label">总收入 · ${global.UI.esc(range.label)}</div><div class="ss-val green">¥ ${global.UI.fmtMoney(sum.total.in)}</div></div>
        <div class="stat-sum ss-out"><div class="ss-label">总支出 · ${global.UI.esc(range.label)}</div><div class="ss-val red">¥ ${global.UI.fmtMoney(sum.total.out)}</div></div>
        <div class="stat-sum ss-net"><div class="ss-label">结余</div><div class="ss-val" style="color:${net >= 0 ? 'var(--green)' : 'var(--red)'}">¥ ${global.UI.fmtMoney(net)}</div></div>
        <div class="stat-sum ss-count"><div class="ss-label">账单笔数</div><div class="ss-val">${sum.count}</div></div>
      </div>
      ${sum.skipped ? `<div class="stat-note">另有 ${sum.skipped} 笔账单标记为「不计入收支统计」，未参与上面的收支合计与占比。</div>` : ''}
      <div class="card">
        <div class="card-title">
          <span class="bar"></span>
          <select id="stats-dim" class="search-input" style="width:auto;min-width:205px;height:32px;padding:0 10px;font-size:12.5px;font-weight:600" title="切换汇总维度">
            ${DIMS.map((d) => `<option value="${d.key}"${state.dim === d.key ? ' selected' : ''}>${d.label}</option>`).join('')}
          </select>
        </div>
        <div class="table-wrap"><table class="tbl" id="stats-table">
          <thead><tr><th>${dim.col}</th><th style="text-align:right">总支出</th><th style="text-align:right">总收入</th><th style="text-align:right">占比(支)</th></tr></thead>
          <tbody>${rows.length ? trs : '<tr><td colspan="4" class="empty-tip">该范围内暂无账单</td></tr>'}</tbody>
        </table></div>
      </div>
      ${rows.length ? `
      <div class="card">
        <div class="card-title"><span class="bar"></span>支出分布图 <small style="font-weight:400;color:var(--muted)">${dim.label}</small></div>
        <div style="position:relative;height:260px"><canvas id="st-chart"></canvas></div>
      </div>` : ''}`;

    const dimSel = box.querySelector('#stats-dim');
    if (dimSel) {
      dimSel.addEventListener('change', (e) => {
        state.dim = e.target.value;
        renderResult(el);
      });
    }

    // 点任意一行 → 该组的记账明细
    box.querySelectorAll('#stats-table tbody tr').forEach((tr, i) => {
      if (!rows[i]) return;
      tr.classList.add('stat-row');
      tr.addEventListener('click', () => openGroupRecords(rows[i], range));
    });

    el.querySelectorAll('.row-logo').forEach((l) => { global.Icons.fillLogo(l, l.dataset.nm); });
    if (rows.length) drawChart(rows);
  }

  // 只画支出最多的八个分组
  function drawChart(rows) {
    const cv = document.getElementById('st-chart');
    const top = rows.slice(0, 8);
    new global.Chart(cv, {
      type: 'bar',
      data: {
        labels: top.map((r) => r.name),
        datasets: [{
          label: '总支出',
          data: top.map((r) => r.out.toFixed(2)),
          backgroundColor: 'rgba(99,102,241,.75)',
          borderRadius: 8,
          maxBarThickness: 42
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, ticks: { color: '#8a90a3' } },
          y: { beginAtZero: true, ticks: { color: '#8a90a3' } }
        }
      }
    });
  }

  global.Stats = {
    calcRange: calcRange,
    verifyPdf: verifyPdfFile,
    rowsToBills: rowsToBills,
    guideFilePermission: showPermGuide
  };
  global.Pages = global.Pages || {};
  global.Pages.stats = { render: render };
})(window);
