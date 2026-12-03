// node tools/trip.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import { applyOps, outline, render, isBase, kindOf, KINDS } from './trip.mjs';

const load = () => JSON.parse(readFileSync(new URL('../trips/christmas-ski-trip.json', import.meta.url), 'utf8'));
const tpl = readFileSync(new URL('../trips/christmas-ski-trip.template.html', import.meta.url), 'utf8');
const lf = (s) => s.replace(/\r\n/g, '\n');
let pass = 0;
const test = (name, fn) => { fn(); pass++; console.log(`✓ ${name}`); };

test('沒修改時產出與目前網頁一致', () => {
  const orig = readFileSync(new URL('../christmas-ski-trip.html', import.meta.url), 'utf8');
  assert.equal(render(load(), tpl), lf(orig));
  assert.ok(orig.includes('這頁由 tools/trip.mjs 產生'));
});

test('outline 有一覽與每項編號', () => {
  const o = outline(load());
  assert.match(o, /D2-\d+ 15:00 淺草和服體驗/);
  assert.match(o, /D2 12\/25（五）[^\n]*\n  一覽：👘 淺草和服體驗｜晚上：/);
  assert.match(o, /D4-\d+ （無時間） Kisarapia 摩天輪公園（就在 Outlet 隔壁/);
});

test('改時間、標題、說明', () => {
  const t = load();
  // 群組會在 D2 插項目，編號從資料找
  const n = t.days[1].items.findIndex(i => i.title === '淺草和服體驗') + 1;
  const c = applyOps(t, [{ op: 'update_item', day: 'D2', index: n, fields: { when: '16:00', sub: '記得預約' } }]);
  assert.match(c[0], new RegExp(`D2 第 ${n} 項「15:00 淺草和服體驗」`));
  assert.match(c[0], /」改成「16:00 淺草和服體驗（記得預約）」/);  assert.match(render(t, tpl), /<span class="when">16:00<\/span><span class="what"><strong>淺草和服體驗<\/strong><span class="sub">記得預約<\/span>/);
});

test('新增、刪除、拿掉說明', () => {
  const t = load();
  applyOps(t, [
    { op: 'add_item', day: 'd4', after: 1, item: { when: '18:30', title: '燒肉晚餐', sub: '木更津站附近' } },
    { op: 'remove_item', day: 'D4', index: 3 },
    { op: 'update_item', day: 'D4', index: 1, fields: { sub: '' } },
  ]);
  // 行程資料會被群組改來改去，期望值從原資料算：插在第 1 項後、再刪掉新的第 3 項（原本的第 2 項）
  const orig = load().days[3].items.map(i => i.title);
  assert.deepEqual(t.days[3].items.map(i => i.title), [orig[0], '燒肉晚餐', ...orig.slice(2)]);
  assert.ok(!('sub' in t.days[3].items[0]));
});

test('改每日標題與一覽', () => {
  const t = load();
  const c = applyOps(t, [
    { op: 'set_day', day: 'D4', place: '🛍️ 木更津 Outlet → 🍖 燒肉' },
    { op: 'set_glance', day: 'D4', note: '晚上：木更津吃燒肉', emoji: '🍖' },
  ]);
  assert.equal(c.length, 2);
  const html = render(t, tpl);
  assert.match(html, /<div class="d-place">🛍️ 木更津 Outlet → 🍖 燒肉<\/div>/);
  assert.match(html, /<div class="g-emoji">🍖<\/div>/);
});

test('值沒變的欄位不列進說明；全部沒變就擋下', () => {
  const t = load();
  const d3 = t.days[2];
  const c = applyOps(t, [{ op: 'set_day', day: 'D3', date: d3.date, place: '⛷️ 神樂 → 🍽️ 東京站' }, { op: 'set_glance', day: 'D3', emoji: d3.glance.emoji, note: '晚上：東京站' }]);
  assert.deepEqual(c, ['D3 地點改成「⛷️ 神樂 → 🍽️ 東京站」', '行程一覽 12/26 備註改成「晚上：東京站」']);
  assert.throws(() => applyOps(load(), [{ op: 'set_day', day: 'D3', date: d3.date }]), /沒有要改的/);
});

test('塞 HTML 會被跳脫', () => {
  const t = load();
  applyOps(t, [{ op: 'add_item', day: 'D1', item: { title: '<script>alert(1)</script>', sub: '<img src=x onerror=alert(1)>' } },
    { op: 'set_glance', day: 'D1', place: '<b>x</b>' }]);
  const html = render(t, tpl);
  assert.ok(!html.includes('<script>alert(1)'));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('<b>x</b>'));
});

test('文字裡的 $ 替換碼照字面輸出', () => {
  const t = load();
  applyOps(t, [{ op: 'add_item', day: 'D1', item: { title: "費用 $` $' $& $$" } }]);
  const html = render(t, tpl);
  assert.ok(html.includes("<strong>費用 $` $' $&amp; $$</strong>") || html.includes("<strong>費用 $` $' $& $$</strong>"));
  assert.equal(html.split('<!DOCTYPE html>').length, 2); // 模板沒有被複製一份進來
});

test('不合法的修改會被擋', () => {
  const t = load();
  assert.throws(() => applyOps(t, [{ op: 'remove_item', day: 'D1', index: 99 }]), /沒有第 99 項/);
  assert.throws(() => applyOps(t, [{ op: 'update_item', day: 'D9', index: 1, fields: { text: 'x' } }]), /找不到 D9/);
  assert.throws(() => applyOps(t, Array(16).fill({ op: 'remove_item', day: 'D1', index: 1 })), /一次最多/);
  assert.throws(() => applyOps(t, [{ op: 'update_item', day: 'D1', index: 1, fields: { title: 'x'.repeat(41) } }]), /太長/);
  assert.throws(() => applyOps(t, [{ op: 'update_item', day: 'D1', index: t.days[0].items.findIndex(x => !x.title) + 1, fields: { text: '' } }]), /不能是空的/);
  assert.throws(() => applyOps(t, [{ op: 'drop_table', day: 'D1' }]), /不認得/);
  assert.throws(() => applyOps(t, []), /沒有修改/);
});

test('補充資訊：outline 讀得到、可以整個換掉或拿掉（字會跳脫）', () => {
  // 用自己的樣本，不靠線上資料（群組隨時會改行程）
  const sample = load();
  sample.days[1].moreHtml = '      <details class="more">\n        <summary>測試資訊</summary>\n        <div class="inner"><ul><li>📍 A 地點</li><li>💡 17:00～23:00</li></ul></div>\n      </details>';
  assert.match(outline(sample), /D2[\s\S]*補充資訊「測試資訊」：📍 A 地點／💡 17:00～23:00/);
  const t = load();
  const c = applyOps(t, [{ op: 'set_more', day: 'D2', title: '晴空塔聖誕市集資訊', lines: ['📍 晴空塔城 4F 廣場', '<script>alert(1)</script>'] }]);
  assert.match(c[0], /D2 補充資訊改成「晴空塔聖誕市集資訊」：📍 晴空塔城 4F 廣場／/);
  const html = render(t, tpl);
  assert.ok(html.includes('<summary>晴空塔聖誕市集資訊</summary>'));
  assert.ok(html.includes('<li>&lt;script&gt;alert(1)&lt;/script&gt;</li>'));
  assert.ok(!html.includes('六本木聖誕市集資訊'));
  assert.match(applyOps(t, [{ op: 'remove_more', day: 'D2' }])[0], /D2 刪掉補充資訊「晴空塔聖誕市集資訊」/);
  assert.throws(() => applyOps(t, [{ op: 'remove_more', day: 'D2' }]), /沒有補充資訊/);
  assert.throws(() => applyOps(load(), [{ op: 'set_more', day: 'D2', title: 'x', lines: [] }]), /至少要一行/);
  assert.throws(() => applyOps(load(), [{ op: 'set_more', day: 'D2', title: 'x', lines: Array(9).fill('a') }]), /最多 8 行/);
});

const baseTpl = readFileSync(new URL('../trips/_base.template.html', import.meta.url), 'utf8');
const fresh = () => ({ title: '測試行程', meta: { title: '測試行程', dates: '', subtitle: '' }, days: [], info: [], links: [] });

test('日期切換：兩個模板的分頁區塊一致，產出的網頁有帶到', () => {
  const blocks = (s) => [...lf(s).matchAll(/TABS-BEGIN[\s\S]*?TABS-END/g)].map(m => m[0]);
  const a = blocks(tpl), b = blocks(baseTpl);
  assert.equal(a.length, 2); // CSS 一段、script 一段
  assert.deepEqual(a, b);
  assert.ok(a[1].includes('navigator.webdriver')); // 小帥截圖靠這個維持全部直排，不能拿掉
  const html = render(load(), tpl);
  assert.ok(html.indexOf('TABS-BEGIN', html.indexOf('id="d1"')) > 0); // script 在每日行程後面
});

test('通用版面：空行程也產得出網頁', () => {
  const html = render(fresh(), baseTpl);
  assert.ok(html.includes('<title>測試行程 — 行程表</title>'));
  assert.ok(html.includes('<h1>測試行程</h1>'));
  assert.ok(html.includes('還沒有排行程'));
  assert.ok(!html.includes('<!-- TRIP-'));
  assert.ok(!html.includes('<div class="info-section">') && !html.includes('<div class="links-section">'));
  assert.match(outline(fresh()), /通用版面[\s\S]*還沒有任何一天/);
});

test('通用版面：新增天數、頁首、資訊、連結，全部跳脫', () => {
  const t = fresh();
  const c = applyOps(t, [
    { op: 'set_meta', title: '2028 北海道<b>', dates: '1/20（四）— 1/24（一）・5 天', subtitle: '高雄 ⇄ 札幌' },
    { op: 'add_day', date: '1/20', weekday: '四', emoji: '✈️', place: '飛札幌', note: '華航 08:00', color: 'fly' },
    { op: 'add_day', date: '1/21', weekday: '五', emoji: '⛷️', place: '二世谷', color: 'ski' },
    { op: 'add_day', after: 0, date: '1/19', weekday: '三', place: '前一天集合' },
    { op: 'set_info', title: '🏨 住宿', hint: '札幌 2 晚', lines: ['JR Tower Hotel', '<img src=x>'] },
    { op: 'add_link', title: '二世谷雪況', url: 'https://www.niseko.ne.jp/' },
  ]);
  assert.equal(c.length, 6);
  assert.deepEqual(t.days.map(d => `${d.id}${d.key}${d.date}`), ['D1d11/19（三）', 'D2d21/20（四）', 'D3d31/21（五）']);
  // 新增的那天能直接加行程
  applyOps(t, [{ op: 'add_item', day: 'D2', item: { when: '08:00', title: '高雄出發' } }]);
  const html = render(t, baseTpl);
  assert.ok(html.includes('<h1>2028 北海道&lt;b&gt;</h1>'));
  assert.ok(html.includes('<li>&lt;img src=x&gt;</li>'));
  assert.ok(html.includes('<a href="https://www.niseko.ne.jp/" target="_blank" rel="noopener">二世谷雪況</a>'));
  assert.ok(html.includes('id="d2"') && html.includes('高雄出發'));
  assert.match(outline(t), /資訊「🏨 住宿」（札幌 2 晚）：JR Tower Hotel／<img src=x>[\s\S]*連結 1\. 二世谷雪況/);
  // 刪一天後重新編號
  assert.match(applyOps(t, [{ op: 'remove_day', day: 'D1' }])[0], /刪掉 D1 1\/19（三）/);
  assert.deepEqual(t.days.map(d => d.id), ['D1', 'D2']);
  assert.equal(t.days[0].items[0].title, '高雄出發');
  // 同名資訊是整塊替換、可刪；連結可刪
  applyOps(t, [{ op: 'set_info', title: '🏨 住宿', lines: ['換飯店'] }]);
  assert.deepEqual(t.info, [{ title: '🏨 住宿', hint: '札幌 2 晚', lines: ['換飯店'] }]);
  applyOps(t, [{ op: 'remove_info', title: '🏨 住宿' }, { op: 'remove_link', index: 1 }]);
  assert.deepEqual([t.info, t.links], [[], []]);
});

test('通用版面：不合法的擋下、手刻版面不能用', () => {
  const t = fresh();
  assert.throws(() => applyOps(t, [{ op: 'add_link', title: 'x', url: 'javascript:alert(1)' }]), /https/);
  assert.throws(() => applyOps(t, [{ op: 'add_link', title: 'x', url: 'https://a.com/"onmouseover=1' }]), /https/);
  assert.throws(() => applyOps(t, [{ op: 'add_day', date: '明天', place: 'x' }]), /1\/30/);
  assert.throws(() => applyOps(t, [{ op: 'remove_day', day: 'D1' }]), /找不到/);
  assert.throws(() => applyOps(t, [{ op: 'set_info', title: 'x', lines: [] }]), /至少要一行/);
  const many = fresh();
  for (let i = 0; i < 20; i++) applyOps(many, [{ op: 'add_day', date: `2/${i + 1}`, place: 'x' }]);
  assert.throws(() => applyOps(many, [{ op: 'add_day', date: '2/21', place: 'x' }]), /最多 20 天/);
  assert.ok(!isBase(load()));
  assert.throws(() => applyOps(load(), [{ op: 'set_meta', title: 'x' }]), /手刻版面/);
  assert.throws(() => applyOps(load(), [{ op: 'add_day', date: '1/1', place: 'x' }]), /手刻版面/);
});

test('說明外面多包一層括號會拿掉，中間的括號保留', () => {
  const t = load();
  applyOps(t, [
    { op: 'add_item', day: 'D4', item: { when: '19:00', title: 'A', sub: '（另外行動）' } },
    { op: 'add_item', day: 'D4', item: { when: '20:00', title: 'B', sub: '(half)' } },
    { op: 'add_item', day: 'D4', item: { when: '21:00', title: 'C', sub: '（甲）和（乙）' } },
  ]);
  assert.deepEqual(t.days[3].items.slice(-3).map(i => i.sub), ['另外行動', 'half', '（甲）和（乙）']);
});

test('項目分類：關鍵字與優先順序', () => {
  const k = (title, text) => kindOf({ when: '', title, text });
  assert.equal(k('錦糸町 → 東京站'), 'move');
  assert.equal(k('新宿 → 錦糸町', '（晚餐／回飯店）'), 'move');       // 箭頭優先於用餐
  assert.equal(k('搭三俣纜車上山'), 'move');
  assert.equal(k('高雄出發'), 'move');
  assert.equal(k('歸還雪具、領行李、買便當'), 'prep');                // 手續優先於用餐
  assert.equal(k('櫻雪具出租 租借雪具與著裝'), 'prep');
  assert.equal(k(undefined, '入住錦糸町'), 'prep');
  assert.equal(k('晚餐方案 A：會場旁先吃'), 'food');
  assert.equal(k('豐洲市場', '吃早餐逛市場'), 'food');
  assert.equal(k('神樂滑雪場 滑雪課程', '（請教練）'), 'ski');
  assert.equal(k('進階新手組', '：Sunrise Express 上山腰'), 'ski');
  assert.equal(k('冬季巡遊雪景公園'), 'sight');                        // 有「雪」但不是滑雪
  assert.equal(k(undefined, 'Sanrio 旗艦店 + Cafe 🎀'), 'sight');
  assert.equal(k('淺草和服體驗'), 'sight');                            // 都沒中算活動
  // sub 不參與判斷
  assert.equal(kindOf({ when: '', title: '橫濱 YORUNOYO 燈光藝術秀', sub: '搭巴士、吃晚餐' }), 'sight');
});

test('項目分類：type 覆寫、改標題後回到自動判斷', () => {
  assert.equal(kindOf({ title: '十和田湖巴士', type: 'sight' }), 'sight');
  assert.equal(kindOf({ title: '十和田湖巴士', type: 'constructor' }), 'move'); // 不合法的 type 不理
  const t = load();
  t.days[0].items[0].type = 'food';
  assert.match(render(t, tpl), /id="d1"[\s\S]*?<ul class="plan">\n        <li class="k-food"><span class="when">/);
  applyOps(t, [{ op: 'update_item', day: 'D1', index: 1, fields: { sub: '改說明' } }]);
  assert.equal(t.days[0].items[0].type, 'food');                      // 只改說明：保留
  applyOps(t, [{ op: 'update_item', day: 'D1', index: 1, fields: { title: '高雄出發' } }]);
  assert.ok(!('type' in t.days[0].items[0]));                         // 改標題：拿掉
});

test('項目分類：每一項都有類別，兩個模板的配色區塊一致', () => {
  const t = load();
  const html = render(t, tpl);
  const n = t.days.reduce((s, d) => s + d.items.length, 0);
  assert.equal((html.match(/<li class="k-(move|ski|food|sight|prep)"><span class="when">/g) || []).length, n);
  assert.ok(!html.includes('<li><span class="when">'));
  const block = (s) => /KIND-BEGIN[\s\S]*?KIND-END/.exec(lf(s))?.[0];
  assert.ok(block(tpl));
  assert.equal(block(tpl), block(baseTpl));
  for (const [k, name] of Object.entries(KINDS)) assert.ok(block(tpl).includes(`.plan li.k-${k} .what::before { content: "${name}"; }`), k); // 標籤字跟 KINDS 一致
});

test('通用版面的行程網頁也與資料一致', () => {
  const snow = JSON.parse(readFileSync(new URL('../trips/snow-trip-2027.json', import.meta.url), 'utf8'));
  assert.equal(render(snow, baseTpl), lf(readFileSync(new URL('../snow-trip-2027.html', import.meta.url), 'utf8')));
});

test('行程切換鈕：兩個模板區塊一致、只有一顆是目前這頁、連到的檔都在', () => {
  const block = (s) => /SWITCH-BEGIN[\s\S]*?SWITCH-END/.exec(lf(s))?.[0];
  assert.ok(block(tpl));
  assert.equal(block(tpl), block(baseTpl));
  for (const [name, tp] of [['christmas-ski-trip', tpl], ['snow-trip-2027', baseTpl]]) {
    const t = JSON.parse(readFileSync(new URL(`../trips/${name}.json`, import.meta.url), 'utf8'));
    assert.deepEqual(t.switch.filter(s => s.current).map(s => s.href), [`${name}.html`]);
    for (const s of t.switch) readFileSync(new URL(`../${s.href}`, import.meta.url));
    const html = render(t, tp);
    assert.equal((html.match(/aria-current="page"/g) || []).length, 1);
    assert.ok(html.indexOf('<nav class="trip-switch"') < html.indexOf('<div class="glance">'));
  }
});

test('行程切換鈕：跳脫、不合法連結擋下、沒有 switch 就不輸出', () => {
  const t = load();
  t.switch = [{ label: '<b>x', sub: '', href: 'a.html' }];
  assert.ok(render(t, tpl).includes('&lt;b&gt;x'));
  for (const href of ['https://evil.example/a.html', 'javascript:1', 'a.html" onclick="x', '../a.html', undefined]) {
    t.switch = [{ label: 'x', sub: '', href }];
    assert.throws(() => render(t, tpl), /連結不合法/);
  }
  delete t.switch;
  const html = render(t, tpl);
  assert.ok(!html.includes('<nav class="trip-switch"') && !html.includes('TRIP-SWITCH'));
});

test('各種螢幕寬度：兩個模板的 RWD 區塊一致；說明的「｜」拆行且照樣跳脫', () => {
  const block = (x) => /RWD-BEGIN[\s\S]*?RWD-END/.exec(lf(x))?.[0];
  assert.ok(block(tpl));
  assert.equal(block(tpl), block(baseTpl));
  const t = load();
  t.days[1].items = [{ when: '', title: 'a', sub: '一｜<b>二｜' }, { when: '', title: 'b', sub: '只有一段' }];
  const html = render(t, tpl);
  assert.ok(html.includes('<span class="sub"><span class="sl">一</span><span class="sl">&lt;b&gt;二</span></span>'));
  assert.ok(html.includes('<span class="sub">只有一段</span>'));
});

const AT = '2026-11-26 14:05';
const addC = (day, text, by = '葶', at = AT) => ({ op: 'add_comment', day, text, by, at });

test('留言：新增後網頁出現留言區（名字、時間、內容）', () => {
  const t = load();
  const c = applyOps(t, [addC('D3', '神樂雪具記得帶手套')]);
  assert.deepEqual(c, ['D3 第 1 則留言 葶：「神樂雪具記得帶手套」']);
  assert.deepEqual(t.days[2].comments, [{ no: 1, by: '葶', at: AT, text: '神樂雪具記得帶手套' }]);
  const html = render(t, tpl);
  assert.match(html, /id="d3"[\s\S]*?<div class="cmts">[\s\S]*?<span class="c-no">1<\/span><span class="c-by">葶<\/span><span class="c-at">11\/26 14:05<\/span><span class="c-text">神樂雪具記得帶手套<\/span>/);
  assert.equal((html.match(/class="cmts"/g) || []).length, 1); // 只有 D3 有
  assert.ok(!render(load(), tpl).includes('class="cmts"'));   // 沒留言就沒有留言區
});

test('留言：跳脫、各種擋下', () => {
  const t = load();
  applyOps(t, [addC('D1', '<script>alert(1)</script>', '<img src=x onerror>')]);
  const html = render(t, tpl);
  assert.ok(!html.includes('<script>alert') && !html.includes('<img src=x'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  const bad = (op, re) => assert.throws(() => applyOps(load(), [op]), re);
  bad(addC('D1', ''), /不能是空的/);
  bad(addC('D1', 'a'.repeat(101)), /太長/);
  bad(addC('D1', 'hi', 'b'.repeat(21)), /太長/);
  bad(addC('D1', 'hi', '葶', '2026/11/26 14:05'), /時間格式/);
  bad(addC('D1', 'hi', '葶', null), /時間格式/);
  bad(addC('D1', 'hi', '葶', '2026-99-99 99:99'), /時間格式/);
  bad(addC('D1', '  \n \n '), /不能是空的/);
  const ok = load();
  applyOps(ok, [addC('D1', '😀'.repeat(100))]);                   // emoji 算 1 字
  applyOps(ok, [addC('D1', '第一行  有空白\r\n\n\n\n第二行 ')]);      // 換行保留、多的空行壓成一行
  assert.equal(ok.days[0].comments[1].text, '第一行 有空白\n\n第二行');
  bad(addC('D99', 'hi'), /找不到/);
  bad({ op: 'remove_comment', day: 'D1', index: 1 }, /沒有第 1 則留言/);
  const full = load();
  applyOps(full, Array.from({ length: 15 }, (_, i) => addC('D2', `第${i}`)));
  applyOps(full, Array.from({ length: 5 }, (_, i) => addC('D2', `第${i + 15}`)));
  assert.throws(() => applyOps(full, [addC('D2', '第 21 則')]), /留言滿了/);
  const dup = load();
  applyOps(dup, [addC('D1', '同一句')]);
  assert.throws(() => applyOps(dup, [addC('D1', '同一句')]), /已經有了/);
  applyOps(dup, [addC('D1', '同一句', '別人')]); // 不同人可以講一樣的話
});

test('留言：固定編號刪除、刪光後留言區消失、outline 只給則數不給內容', () => {
  const t = load();
  applyOps(t, ['一', '二', '三', '四', '五', '六'].map(x => addC('D4', x)));
  const o = outline(t);
  assert.match(o, /網頁上這天有 6 則留言（內容不提供）/);
  assert.ok(!o.includes('：四'));                                     // 留言內容不給 AI
  const c = applyOps(t, [{ op: 'remove_comment', day: 'D4', index: 2 }]);
  assert.deepEqual(c, ['D4 刪掉留言 葶：「二」']);
  assert.deepEqual(t.days[3].comments.map(x => `${x.no}${x.text}`), ['1一', '3三', '4四', '5五', '6六']);
  assert.throws(() => applyOps(t, [{ op: 'remove_comment', day: 'D4', index: 2 }]), /沒有第 2 則留言/); // 同一句重送不會刪到別人
  assert.deepEqual(applyOps(t, [addC('D4', '七')]), ['D4 第 7 則留言 葶：「七」']);    // 新的接著最大編號
  applyOps(t, [1, 3, 4, 5, 6, 7].map(n => ({ op: 'remove_comment', day: 'D4', index: n })));
  assert.ok(!('comments' in t.days[3]));
  assert.equal(render(t, tpl), render(load(), tpl));
});

test('留言：通用版面插入／刪掉天數時留言跟著那天走', () => {
  const t = fresh();
  applyOps(t, [{ op: 'add_day', date: '1/30', place: 'A' }, { op: 'add_day', date: '1/31', place: 'B' }]);
  applyOps(t, [addC('D2', 'B 的留言')]);
  applyOps(t, [{ op: 'add_day', date: '1/29', place: 'Z', after: 0 }]);
  assert.equal(t.days[2].place.endsWith('B'), true);
  assert.equal(t.days[2].comments[0].text, 'B 的留言');
  const c = applyOps(t, [{ op: 'remove_day', day: 'D3' }]);
  assert.match(c[0], /含 0 項行程、1 則留言/);
  assert.ok(render(t, baseTpl).includes('class="cmt-hint"'));
});

test('留言：兩個模板的留言區塊一致', () => {
  const block = (s) => /CMT-BEGIN[\s\S]*?CMT-END/.exec(lf(s))?.[0];
  assert.ok(block(tpl) && block(tpl) === block(baseTpl));
  const hint = (s) => /<p class="cmt-hint">.*<\/p>/.exec(s)?.[0];
  assert.ok(hint(tpl) && hint(tpl) === hint(baseTpl));
});

console.log(`\n${pass} 項全部通過`);
