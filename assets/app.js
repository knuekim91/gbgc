/* 경북여상 업무 허브 — 프론트엔드 */
(function () {
  'use strict';

  var API = (window.HUB_CONFIG && window.HUB_CONFIG.apiUrl || '').trim();
  var NL = String.fromCharCode(10);
  var LS = { token: 'gbgc.token', fav: 'gbgc.fav', theme: 'gbgc.theme', cal: 'gbgc.cal',
             name: 'gbgc.name', remember: 'gbgc.remember',
             asOpen: 'gbgc.asOpen', mhOpen: 'gbgc.mhOpen', openView: 'gbgc.openView' };

  var state = {
    links: [], depts: [], config: {}, me: null, users: [],
    progress: {}, open: [], filter: 'all', q: '',
    cal: ''                           // '' | '2' | '4' — 펼침 복원은 LS.openView 로
  };

  var $  = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  /* ── 저장소 ───────────────────────── */

  function store(key, val) {
    try {
      if (val === undefined) return localStorage.getItem(key);
      if (val === null) localStorage.removeItem(key); else localStorage.setItem(key, val);
    } catch (e) { /* 시크릿 모드 등 */ }
    return null;
  }

  function favs() {
    try { return JSON.parse(store(LS.fav) || '[]'); } catch (e) { return []; }
  }
  function toggleFav(id) {
    var list = favs();
    var i = list.indexOf(id);
    if (i < 0) list.push(id); else list.splice(i, 1);
    store(LS.fav, JSON.stringify(list));
    return i < 0;
  }

  /* ── API ───────────────────────── */

  /**
   * 단추를 눌린 상태로 잠그고 글자를 바꿉니다. 되돌리는 함수를 돌려줍니다.
   *
   * Apps Script 왕복이 3~7초씩 걸립니다. 그동안 아무 반응이 없으면
   * 선생님들은 멈춘 줄 아시고 다시 누르십니다.
   */
  function busy(btn, label) {
    var was = btn.textContent;
    btn.disabled = true;
    btn.textContent = label;
    return function () { btn.disabled = false; btn.textContent = was; };
  }

  function api(action, payload) {
    if (!API) return Promise.reject(new Error('SETUP'));
    var body = Object.assign({ action: action, token: store(LS.token) || '' }, payload || {});
    return fetch(API, {
      method: 'POST',
      // text/plain 으로 보내야 CORS 사전요청(preflight) 없이 Apps Script에 도달합니다.
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow'
    })
      .then(function (r) { return r.text(); })
      .then(function (t) {
        var data;
        try { data = JSON.parse(t); }
        catch (e) { throw new Error('서버 응답을 읽지 못했습니다. 웹앱 배포 설정을 확인해 주세요.'); }
        if (!data.ok) {
          // 화면(GitHub Pages)은 바로 바뀌지만 서버(Apps Script)는 재배포해야
          // 새 기능을 압니다. 그 사이에 나오는 오류를 알아볼 수 있게 바꿉니다.
          if (String(data.error || '').indexOf('알 수 없는 요청') === 0) {
            throw new Error('이 기능은 서버에 아직 반영되지 않았습니다.' + NL +
              '관리자 선생님께 Apps Script 재배포를 부탁해 주세요.');
          }
          throw new Error(data.error || '알 수 없는 오류');
        }
        return data;
      });
  }

  /* ── 표시 도우미 ───────────────────────── */

  var DEPT_HUE = {
    '교장': 240, '교감': 165,
    '교무부': 25, '연구부': 35, '학생부': 45, '진로창체부': 330, '기본학력방과후부': 270,
    '복지상담부': 300, '특성화교육과정부': 210, '산학협력부': 195, '전문교육부': 145,
    '인성학부모부': 15, '1학년': 55, '2학년': 85, '3학년': 110,
    // 출석부모음은 이름을 흘려 색을 뽑으면 hue 59 — 학생부·1학년과 거의
    // 같은 색이 됩니다. 캘린더가 색으로 부서를 알리므로 따로 잡아 둡니다.
    '출석부모음': 180
  };

  function deptColor(name) {
    // 창고는 끝난 업무를 담는 곳이라 눈에 덜 띄게 회색으로 둡니다.
    if (name === archiveDept()) return 'hsl(215 12% 52%)';

    var hue = DEPT_HUE[name];
    if (hue === undefined) {
      hue = 0;
      for (var i = 0; i < name.length; i++) hue = (hue * 31 + name.charCodeAt(i)) % 360;
    }
    return 'hsl(' + hue + ' 62% 48%)';
  }

  // 구글시트 공유 설정 안내 — 예전에는 화면 맨 위 띠에 늘 떠 있었지만,
  // 정작 필요한 곳은 링크를 넣는 순간입니다. 그래서 링크 칸 밑으로 옮겼습니다.
  var SHARE_HINT = '구글시트는 [공유 > 링크가 있는 모든 사용자 > 편집자]로 설정한 뒤 등록해 주세요.';

  var TYPE_ICON = {
    sheet: '📊', form: '📝', doc: '📄', slide: '📽️',
    drive: '📁', notion: '🗂️', link: '🔗', task: '📌'
  };

  function detectType(url) {
    if (!String(url || '').trim()) return 'task';   // 링크 없는 업무
    if (/docs\.google\.com\/spreadsheets/i.test(url)) return 'sheet';
    if (/docs\.google\.com\/forms|forms\.gle/i.test(url)) return 'form';
    if (/docs\.google\.com\/document/i.test(url)) return 'doc';
    if (/docs\.google\.com\/presentation/i.test(url)) return 'slide';
    if (/drive\.google\.com/i.test(url)) return 'drive';
    if (/notion\.(so|com)|notion\.site/i.test(url)) return 'notion';
    return 'link';
  }

  var TYPE_LABEL = {
    sheet: '구글시트', form: '구글폼', doc: '구글문서', slide: '구글슬라이드',
    drive: '드라이브', notion: '노션 페이지', link: '웹 페이지', task: '링크 없는 업무'
  };

  // 시각이 아니라 날짜(자정 기준)로 비교해야 "오늘 마감"이 D-1 로 보이지 않습니다.
  function daysLeft(dateStr) {
    if (!dateStr) return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr));
    if (!m) return null;
    var due = new Date(+m[1], +m[2] - 1, +m[3]);
    var today = new Date();
    today = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    return Math.round((due - today) / 86400000);
  }

  function deadlineTag(dateStr) {
    var n = daysLeft(dateStr);
    if (n === null) return '';
    var md = dateStr.slice(5).replace('-', '/');
    if (n < 0)   return '<span class="tag past">' + md + ' 마감</span>';
    if (n === 0) return '<span class="tag urgent">오늘 마감</span>';
    if (n <= 7)  return '<span class="tag urgent">' + md + ' · D-' + n + '</span>';
    return '<span class="tag due">' + md + ' 마감</span>';
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function toast(msg, bad) {
    var el = $('#toast');
    el.textContent = msg;
    el.classList.toggle('bad', !!bad);
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.hidden = true; }, bad ? 4200 : 2400);
  }

  /** 복구용 이메일이 없으면 아무것도 고칠 수 없습니다. */
  function hasEmail() {
    return !!(state.me && String(state.me.email || '').trim());
  }

  function canEdit(dept) {
    if (!state.me || !hasEmail()) return false;
    if (state.me.role === 'admin') return true;
    return state.me.dept.split(',').map(function (s) { return s.trim(); }).indexOf(dept) >= 0;
  }

  /** 창고 부서 이름 — 서버가 부서 목록 맨 뒤에 넣어 보냅니다. */
  function archiveDept() {
    return state.config.archiveDept ||
      (state.depts.length ? state.depts[state.depts.length - 1] : '');
  }

  /**
   * 창고에 있는 업무의 "원래 부서" — 제목 앞 [부서명] 에서 읽습니다.
   * 창고 밖이거나 표시가 없으면 빈 값입니다.
   */
  /** 보관(창고) 업무인가. 새 방식은 상태, 예전 방식은 창고 부서 칸으로 봅니다. */
  function isArchived(l) {
    return l.status === '보관' || String(l.dept || '').trim() === archiveDept();
  }
  /** 보관된 업무의 원래 부서. 예전 방식이면 제목의 [부서]를 읽습니다. */
  function archivedFrom(l) {
    if (!isArchived(l)) return '';
    if (String(l.dept || '').trim() !== archiveDept()) return String(l.dept).trim();
    var m = /^\[([^\]]+)\]/.exec(String(l.title || '').trim());
    var back = m ? m[1].trim() : '';
    return state.depts.indexOf(back) >= 0 ? back : '';
  }
  /** 보낼 수 있었던 사람이면 되돌릴 수도 있어야 합니다. */
  function canRestore(l) {
    var back = archivedFrom(l);
    return !!back && canEdit(back);
  }

  function myDepts() {
    if (!state.me) return [];
    if (state.me.role === 'admin') return state.depts.slice();
    return state.me.dept.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  }

  /* ── 렌더링 ───────────────────────── */

  /**
   * 화면에 뿌릴 순서를 정합니다.
   *
   * sort 값은 등록할 때 한 번 정해지고 수정해도 그대로이므로,
   * 큰 값부터 늘어놓으면 "나중에 올린 것이 위" 가 됩니다.
   * 마감 임박 화면만은 급한 것이 위로 와야 해서 마감일 순으로 둡니다.
   */
  function orderFor(links) {
    if (state.filter === 'due') {
      return links.sort(function (a, b) {
        return (daysLeft(a.deadline) || 0) - (daysLeft(b.deadline) || 0);
      });
    }
    return links.sort(function (a, b) { return (b.sort || 0) - (a.sort || 0); });
  }

  function visibleLinks() {
    var q = state.q.trim().toLowerCase();
    var fav = favs();
    return orderFor(state.links.filter(function (l) {
      if (state.filter === 'fav' && fav.indexOf(l.id) < 0) return false;
      if (state.filter === 'due') {
        var n = daysLeft(l.deadline);
        if (n === null || n < 0 || n > 14) return false;
      }
      if (state.filter === 'mine' && myDepts().indexOf(l.dept) < 0) return false;
      if (state.filter !== 'all' && state.filter !== 'fav' &&
          state.filter !== 'due' && state.filter !== 'mine' && l.dept !== state.filter) return false;
      if (q) {
        var hay = (l.title + ' ' + l.dept + ' ' + (l.note || '') + ' ' +
                   (l.desc || '') + ' ' + fileNames(l)).toLowerCase();
        return q.split(/\s+/).every(function (w) { return hay.indexOf(w) >= 0; });
      }
      return true;
    }));
  }

  /**
   * 다가오는 일정(D-day) — config 시트의 dday 칸에서 읽습니다.
   *   1차 입학설명회=2026-09-11, 방학=2026-12-30
   * 날짜는 2026-09-11 도 9.11 도 됩니다. 연도를 빼면 올해로 봅니다.
   * 이미 지난 일정은 저절로 사라지므로 해마다 날짜만 고치시면 됩니다.
   */
  var FX_LABEL = { '': '효과 없음', pulse: '두근두근', shake: '흔들림', glow: '반짝임' };

  function parseDdays(raw) {
    var year = new Date().getFullYear();
    // 줄바꿈으로도, 쉼표로도 나눌 수 있게 합니다.
    // 이름과 날짜는 마지막 '=' 나 마지막 ',' 로 가릅니다.
    return String(raw || '').split(/[\r\n]+/).reduce(function (acc, line) {
      return acc.concat(line.indexOf('=') >= 0 ? line.split(',') : [line]);
    }, []).map(function (part) {
      part = part.trim();
      if (!part) return null;

      var at = Math.max(part.lastIndexOf('='), part.lastIndexOf(','));
      if (at < 0) return null;

      var label = part.slice(0, at).trim();
      var text = part.slice(at + 1).trim();

      // 날짜 뒤에 @효과 가 붙을 수 있습니다. 없으면 효과 없음입니다.
      var fx = '';
      var atFx = text.indexOf('@');
      if (atFx >= 0) {
        fx = text.slice(atFx + 1).trim();
        text = text.slice(0, atFx).trim();
        if (!FX_LABEL.hasOwnProperty(fx)) fx = '';
      }
      var full = /^(\d{4})[-.\/](\d{1,2})[-.\/](\d{1,2})$/.exec(text);
      var short = /^(\d{1,2})[-.\/](\d{1,2})$/.exec(text);

      var date;
      if (full) date = new Date(+full[1], +full[2] - 1, +full[3]);
      else if (short) date = new Date(year, +short[1] - 1, +short[2]);
      else return null;

      if (!label || isNaN(date)) return null;
      return { label: label, date: date, fx: fx };
    }).filter(Boolean).sort(function (a, b) { return a.date - b.date; });
  }

  function renderDdays() {
    var today = new Date();
    today = new Date(today.getFullYear(), today.getMonth(), today.getDate());

    var items = parseDdays(state.config.dday).filter(function (d) {
      return d.date >= today;            // 지난 일정은 보여 주지 않습니다
    });

    $('#ddays').innerHTML = items.map(function (d) {
      var left = Math.round((d.date - today) / 86400000);
      var md = (d.date.getMonth() + 1) + '.' + d.date.getDate();
      return '<span class="dday' + (d.fx ? ' fx-' + d.fx : '') + '">' +
        '<b>' + esc(d.label) + '</b>' +
        '<span class="dday-date">' + md + '</span>' +
        '<span class="dday-left">' + (left === 0 ? 'D-DAY' : 'D-' + left) + '</span>' +
      '</span>';
    }).join('');
  }

  /**
   * 제목 글자를 하나씩 감싸 색과 반짝임을 입힙니다.
   * 「문해력 15」 시작 화면에서 쓰던 방식과 같습니다.
   * 띄어쓰기는 감싸지 않아 색이 이어지는 흐름이 끊기지 않습니다.
   */
  /**
   * 글자를 하나씩 떼어 물결처럼 반짝이게 합니다.
   * 제목과 공지가 같은 효과를 씁니다.
   *
   * step 은 글자 사이의 시간차입니다. 글이 길수록 좁혀야 물결이
   * 한 바퀴 안에 끝까지 닿습니다 (애니메이션 한 주기는 6초).
   */
  function waveText(el, text, step) {
    text = String(text);
    el.setAttribute('aria-label', text);       // 화면낭독기는 통째로 읽도록
    el.innerHTML = text.split('').map(function (ch, i) {
      if (ch === ' ') return ' ';
      return '<span class="title-char" style="animation-delay:' +
        (i * step).toFixed(2) + 's">' + esc(ch) + '</span>';
    }).join('');
  }

  function setSiteTitle(text) {
    waveText($('#siteTitle'), text, 0.12);
  }

  function setNotice(text) {
    var el = $('#notice');
    text = String(text || '').trim();
    el.hidden = !text;
    if (!text) { el.innerHTML = ''; return; }
    // 공지는 제목보다 기니 시간차를 좁혀 6초 안에 끝까지 훑고 지나가게 합니다.
    waveText(el, text, Math.min(0.12, 5 / Math.max(text.length, 1)));
  }
  setSiteTitle($('#siteTitle').textContent);   // 불러오기 전에도 보이도록

  function renderChips() {
    var counts = {};
    state.links.forEach(function (l) { counts[l.dept] = (counts[l.dept] || 0) + 1; });

    var items = [{ id: 'all', label: '전체', n: state.links.length }];
    if (state.me) items.push({ id: 'mine', label: '내 부서', n: null });
    items.push({ id: 'fav', label: '⭐ 즐겨찾기', n: null });
    items.push({ id: 'due', label: '⏰ 마감 임박', n: null });
    // 업무가 있는 부서는 누구에게나, 아직 비어 있는 부서는 그곳을 맡은
    // 선생님에게만 보여 줍니다. 그래야 첫 업무를 올릴 길이 생깁니다.
    var editable = hasEmail() ? myDepts() : [];
    state.depts.forEach(function (d) {
      if (counts[d]) items.push({ id: d, label: d, n: counts[d], dept: true });
      else if (editable.indexOf(d) >= 0) items.push({ id: d, label: d, n: null, dept: true });
    });
    // config 목록에 없는 부서가 데이터에 있으면 뒤에 붙입니다.
    Object.keys(counts).forEach(function (d) {
      if (state.depts.indexOf(d) < 0) items.push({ id: d, label: d, n: counts[d], dept: true });
    });

    // 부서 칩에는 그 부서 색을 물려 카드·캘린더와 같은 색으로 이어 줍니다.
    $('#chips').innerHTML = items.map(function (it) {
      return '<button class="chip' + (it.dept ? ' dept' : '') + '" type="button"' +
        ' data-f="' + esc(it.id) + '" aria-pressed="' + (state.filter === it.id) + '"' +
        (it.dept ? ' style="--dept:' + deptColor(it.id) + '"' : '') + '>' +
        esc(it.label) +
        (it.n != null ? '<span class="n">' + it.n + '</span>' : '') + '</button>';
    }).join('');
  }

  function renderBoard() {
    var links = visibleLinks();
    var board = $('#board');
    var stateEl = $('#state');

    // 카드에는 진행 중인 업무만 둡니다. 완료·보관 업무는 검색과 달력에서만 보입니다.
    // 창고 필터를 직접 고른 경우와 검색 중에는 전부 보여 줍니다.
    var hideDone = !state.q && state.filter !== archiveDept();
    if (hideDone) {
      links = links.filter(function (l) { return !isArchived(l) && l.done !== '완료'; });
    }

    // 부서 단위로 묶습니다.
    var groups = [], index = {};
    links.forEach(function (l) {
      var key = isArchived(l) ? archiveDept() : l.dept;
      if (!index[key]) { index[key] = { dept: key, items: [] }; groups.push(index[key]); }
      index[key].items.push(l);
    });

    // 편집 권한이 있는데 아직 링크가 없는 부서도 카드로 보여 줍니다.
    if (state.me && hasEmail() && !state.q) {
      var show = (state.filter === 'all' || state.filter === 'mine')
        ? myDepts()
        : (myDepts().indexOf(state.filter) >= 0 ? [state.filter] : []);
      show.forEach(function (d) {
        if (!index[d]) { index[d] = { dept: d, items: [] }; groups.push(index[d]); }
      });
    }

    var order = state.depts;
    groups.sort(function (a, b) {
      var ai = order.indexOf(a.dept), bi = order.indexOf(b.dept);
      return (ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi);
    });

    if (!groups.length) {
      board.innerHTML = '';
      stateEl.className = 'state';
      stateEl.textContent = state.q
        ? '"' + state.q + '" 검색 결과가 없습니다.'
        : (state.filter === 'fav' ? '즐겨찾기한 업무가 없습니다. 업무 옆 ☆ 를 눌러 추가해 보세요.'
        : state.filter === 'due' ? '2주 이내 마감인 항목이 없습니다.'
        : '표시할 링크가 없습니다.');
      stateEl.hidden = false;
      return;
    }
    stateEl.hidden = true;

    var fav = favs();
    board.innerHTML = groups.map(function (g) {
      var editable = canEdit(g.dept);
      // 창고는 업무가 쌓여 길어지므로 처음엔 일부만 보여 주고 '더 보기'로 펼칩니다(검색 중에는 전부).
      var isArch = g.dept === archiveDept(), ARCH_SHOW = 5, DEPT_STEP = 5;
      var shown = g.items, hiddenN = 0;
      if (isArch && !state.q && !state.archOpen && shown.length > ARCH_SHOW) {
        hiddenN = shown.length - ARCH_SHOW; shown = shown.slice(0, ARCH_SHOW);
      }
      // 부서 업무는 5건씩 보여 주고, '더 보기'를 누를 때마다 5건씩 늘립니다. 검색·달력에는 계속 나옵니다.
      var deptLimit = (state.deptLimit && state.deptLimit[g.dept]) || DEPT_STEP;
      var deptFold = !isArch && !state.q && g.items.length > deptLimit;
      if (deptFold) { hiddenN = g.items.length - deptLimit; shown = g.items.slice(0, deptLimit); }
      return '<section class="card" style="--dept:' + deptColor(g.dept) + '">' +
        '<div class="card-head">' +
          '<h2>' + esc(g.dept) + '</h2>' +
          '<span class="count">' + g.items.length + '</span>' +
          '<button class="share" type="button" data-share="' + esc(g.dept) +
            '" title="' + esc(g.dept) + ' 전용 주소 복사" aria-label="' + esc(g.dept) + ' 전용 주소 복사">🔗</button>' +
          (editable ? '<button class="add" type="button" data-add="' + esc(g.dept) +
                      '" title="' + esc(g.dept) + '에 업무 추가" aria-label="' + esc(g.dept) + '에 업무 추가">＋</button>' : '') +
        '</div>' +
        (g.items.length
          ? '<ul class="items">' + shown.map(function (l, i) {
              return itemHtml(l, fav, editable, i === 0, i === shown.length - 1);
            }).join('') + '</ul>' +
            (isArch && !state.q && g.items.length > ARCH_SHOW
              ? '<button type="button" class="arch-more" data-archmore>' + (state.archOpen ? '접기' : '더 보기 (' + hiddenN + '건)') + '</button>'
              : '') +
            (!isArch && !state.q && (deptFold || deptLimit > DEPT_STEP)
              ? '<div class="dept-more">' +
                  (deptFold ? '<button type="button" class="arch-more" data-deptmore="' + esc(g.dept) + '" data-dir="more">더 보기 (' + Math.min(DEPT_STEP, hiddenN) + '건 추가 · 남은 ' + hiddenN + '건)</button>' : '') +
                  (deptLimit > DEPT_STEP ? '<button type="button" class="arch-more" data-deptmore="' + esc(g.dept) + '" data-dir="less">처음으로 접기</button>' : '') +
                '</div>'
              : '')
          : '<p class="empty-dept">아직 등록된 업무가 없습니다. ＋ 를 눌러 추가해 주세요.</p>') +
      '</section>';
    }).join('');
  }

  $('#board').addEventListener('click', function (e) {
    var dm = e.target.closest('[data-deptmore]');
    if (dm) {
      state.deptLimit = state.deptLimit || {};
      var dk = dm.dataset.deptmore, cur = state.deptLimit[dk] || 5;
      state.deptLimit[dk] = dm.dataset.dir === 'less' ? 5 : cur + 5;
      renderBoard();
      return;
    }
    if (!e.target.closest('[data-archmore]')) return;
    state.archOpen = !state.archOpen;
    renderBoard();
  });

  // 수합 현황 배지 — 대상 인원을 적어 두면 막대와 함께, 아니면 건수만 보여 줍니다.
  /**
   * 순서 바꾸기를 보여 줄 만한 화면인지 봅니다.
   * 검색 중이거나 즐겨찾기·마감 임박 화면에서는 눈에 보이는 이웃과
   * 실제 부서 안의 이웃이 달라서 헷갈리므로 감춥니다.
   */
  function canReorder() {
    return !state.q && state.filter !== 'due' && state.filter !== 'fav';
  }

  /** 그 부서의 업무를 화면에 보이는 순서(위에서 아래)대로 돌려줍니다. */
  function deptItems(dept) {
    return state.links
      .filter(function (l) { return l.dept === dept; })
      .sort(function (a, b) { return (b.sort || 0) - (a.sort || 0); });
  }

  function fileCount(l) { return (l.files || []).length; }
  function fileNames(l) {
    return (l.files || []).map(function (f) { return f.name || ''; }).join(' ');
  }

  function progressTag(l) {
    if (String(l.track).toUpperCase() !== 'Y') return '';
    var p = state.progress[l.id];
    if (!p) return '<span class="prog err">수합 현황 확인 중…</span>';
    if (p.error) return '<span class="prog err" title="' + esc(p.error) + '">수합 현황 –</span>';

    var target = Number(p.target) || 0;
    if (!target) return '<span class="prog">' + p.count + '건 제출</span>';

    var pct = Math.min(100, Math.round(p.count / target * 100));
    return '<span class="prog' + (p.count >= target ? ' done' : '') + '">' +
      '<span class="bar"><i style="width:' + pct + '%"></i></span>' +
      p.count + '/' + target + (p.count >= target ? ' 완료' : '') +
    '</span>';
  }

  function itemHtml(l, fav, editable, first, last) {
    var type = l.type || detectType(l.url);
    var starred = fav.indexOf(l.id) >= 0;
    var showDept = state.filter === 'fav' || state.filter === 'due' || !!state.q;

    var open = state.open.indexOf(l.id) >= 0;
    var pid = 'p-' + l.id;

    // 제목 줄을 누르면 아래로 펼쳐집니다. 링크는 펼친 안에서 엽니다.
    return '<li class="item' + (open ? ' open' : '') + '" data-id="' + esc(l.id) + '">' +
      '<div class="item-head">' +
        '<button class="item-toggle" type="button" data-toggle="' + esc(l.id) + '"' +
          ' aria-expanded="' + open + '" aria-controls="' + pid + '">' +
          '<span class="item-icon" title="' + esc(TYPE_LABEL[type] || '링크') + '">' + (TYPE_ICON[type] || '🔗') + '</span>' +
          '<span class="item-main">' +
            '<span class="item-title" title="' + esc(l.title) + '">' + esc(l.title) + '</span>' +
            '<span class="item-meta">' +
              (showDept || isArchived(l) ? '<span class="tag dept" style="--dept:' + deptColor(archivedFrom(l) || l.dept) + '">' + esc(archivedFrom(l) || l.dept) + '</span>' : '') +
              (l.done === '완료' ? '<span class="tag done">완료</span>' : '') +
              dateTag(l) +
              progressTag(l) +
              (l.note ? '<span class="tag">' + esc(l.note) + '</span>' : '') +
              (l.desc ? '<span class="tag has-desc">내용있음</span>' : '') +
              (fileCount(l) ? '<span class="tag has-file">📎 첨부' +
                 (fileCount(l) > 1 ? ' ' + fileCount(l) : '') + '</span>' : '') +
            '</span>' +
          '</span>' +
          '<span class="caret" aria-hidden="true">▾</span>' +
        '</button>' +
        '<div class="item-tools">' +
          '<button class="tool star' + (starred ? ' on' : '') + '" type="button" data-star="' + esc(l.id) +
            '" aria-label="즐겨찾기" title="' + (starred ? '즐겨찾기 해제' : '즐겨찾기에 추가') + '">' + (starred ? '★' : '☆') + '</button>' +
          (l.url
            ? '<a class="tool" href="' + esc(l.url) + '" target="_blank" rel="noopener noreferrer" aria-label="새 탭에서 열기" title="새 탭에서 열기">↗</a>' +
              '<button class="tool" type="button" data-copy="' + esc(l.id) + '" aria-label="주소 복사" title="링크 주소 복사">⧉</button>'
            : '') +
          (editable && canReorder()
            ? '<button class="tool" type="button" data-move="up" data-id="' + esc(l.id) + '"' +
                (first ? ' disabled' : '') + ' title="위로" aria-label="위로 옮기기">▲</button>' +
              '<button class="tool" type="button" data-move="down" data-id="' + esc(l.id) + '"' +
                (last ? ' disabled' : '') + ' title="아래로" aria-label="아래로 옮기기">▼</button>'
            : '') +
          (canRestore(l)
            ? '<button class="tool back" type="button" data-restore="' + esc(l.id) + '"' +
                ' title="' + esc(archivedFrom(l)) + ' 로 되돌리기" aria-label="원래 부서로 되돌리기">↩</button>'
            : '') +
          (editable
            ? '<button class="tool" type="button" data-edit="' + esc(l.id) + '" aria-label="수정" title="업무 수정">✎</button>' +
              '<button class="tool" type="button" data-del="' + esc(l.id) + '" aria-label="삭제" title="업무 삭제">🗑</button>'
            : '') +
        '</div>' +
      '</div>' +
      '<div class="item-panel" id="' + pid + '"' + (open ? '' : ' hidden') + '>' +
        '<dl class="detail">' +
          '<dt>제목</dt><dd>' + esc(l.title) + '</dd>' +
          '<dt>링크</dt><dd>' +
            (l.url
              ? '<a class="panel-link" href="' + esc(l.url) + '" target="_blank" rel="noopener noreferrer">' + esc(l.url) + '</a>'
              : '') +
          '</dd>' +
          '<dt>첨부파일</dt><dd class="files">' +
            (l.files || []).map(function (fl) {
              return '<a class="panel-link" href="' + esc(fl.url) + '" target="_blank" rel="noopener noreferrer">📎 ' +
                     esc(fl.name || '첨부파일') + '</a>';
            }).join('') +
          '</dd>' +
          '<dt>알릴 내용</dt><dd class="desc">' + esc(l.desc || '') + '</dd>' +
        '</dl>' +
      '</div>' +
    '</li>';
  }

  function renderAuth() {
    var btn = $('#authBtn');
    if (state.me) {
      btn.textContent = state.me.name + ' 선생님';
      btn.classList.remove('btn-ghost');
    } else {
      btn.textContent = '로그인';
      btn.classList.add('btn-ghost');
    }
    $('#fab').hidden = !state.me || !hasEmail();
    $('#needEmail').hidden = !state.me || hasEmail();
  }

  /* ── 마감일 캘린더 ───────────────────────── */

  var WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];

  function midnight(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function ymdKey(d) {
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) +
           '-' + ('0' + d.getDate()).slice(-2);
  }


  function parseYMD(v) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ''));
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }

  /** 업무의 일정 구간을 구합니다. 시작·마감 한쪽만 있으면 하루짜리입니다. */
  function evRange(l) {
    var s = parseYMD(l.start), e = parseYMD(l.deadline);
    if (!s && !e) { s = e = parseYMD(l.createdAt); if (!s) return null; }
    if (!s) s = e;
    if (!e) e = s;
    if (s > e) { var t = s; s = e; e = t; }
    return { s: s, e: e };
  }

  function mdSlash(ymd) { return String(ymd).slice(5).replace('-', '/'); }

  /** 날짜 꼬리표 — 여러 날 행사는 "10/8~10/10", 하루는 기존 D-day 식으로. */
  function dateTag(l) {
    if (l.start && l.deadline && l.start !== l.deadline) {
      var n = daysLeft(l.deadline);
      var cls = n === null ? 'due' : (n < 0 ? 'past' : (n <= 7 ? 'urgent' : 'due'));
      return '<span class="tag ' + cls + '">' + mdSlash(l.start) + '~' + mdSlash(l.deadline) + '</span>';
    }
    return deadlineTag(l.deadline);
  }

  // 업무 캘린더의 기준 날짜. ‹ › 로 한 주·한 달씩 옮기고, '오늘'로 돌아옵니다.
  var calAnchor = null;
  function calBase() { return calAnchor ? midnight(calAnchor) : midnight(new Date()); }
  function calShift(dir) {
    var b = calBase();
    if (state.cal === 'month') calAnchor = new Date(b.getFullYear(), b.getMonth() + dir, 1);
    else calAnchor = addDays(b, 7 * dir);
    renderCalendar();
  }
  function calToday() { calAnchor = null; renderCalendar(); }

  function renderCalendar() {
    var sc = state.cal;                 // '' | 'week' | 'month'
    $('#calendar').hidden = !sc;
    if (!sc) return;

    var today = midnight(new Date());
    var base = calBase();

    // 걸러 놓은 목록을 그날 카드에 모읍니다. 여러 날 업무는 시작~마감 사이 '모든 날'에 표시합니다.
    var byDay = {};                     // ymd → [업무...]
    visibleLinks().forEach(function (l) {
      var r = evRange(l);
      if (!r) return;
      for (var d = new Date(r.s); d <= r.e; d = addDays(d, 1)) {
        var k = ymdKey(d);
        (byDay[k] = byDay[k] || []).push(l);
      }
    });

    // 보여 줄 주(일요일 시작)들과 머리말을 정합니다.
    var weeksArr = [], title, inMonth = null;
    if (sc === 'week') {
      var ws = addDays(base, -base.getDay());
      weeksArr.push(ws);
      var we = addDays(ws, 6);
      title = (ws.getFullYear()) + '년 ' + (ws.getMonth() + 1) + '/' + ws.getDate() + ' – ' + (we.getMonth() + 1) + '/' + we.getDate();
    } else {
      var mo = base.getMonth(), yr = base.getFullYear();
      inMonth = mo;
      var first = new Date(yr, mo, 1), mend = new Date(yr, mo + 1, 0);
      for (var d0 = addDays(first, -first.getDay()); d0 <= mend; d0 = addDays(d0, 7)) weeksArr.push(new Date(d0));
      title = yr + '년 ' + (mo + 1) + '월';
    }

    var head =
      '<div class="cal-head">' +
        '<div class="cal-title">📅 업무 캘린더 <span class="cal-span">' + title + '</span></div>' +
        '<div class="cal-tools">' +
          '<button type="button" class="calpick' + (sc === 'week' ? ' on' : '') + '" data-view="cal" data-scope="week">주</button>' +
          '<button type="button" class="calpick' + (sc === 'month' ? ' on' : '') + '" data-view="cal" data-scope="month">월</button>' +
          '<span class="cal-nav">' +
            '<button type="button" class="calnav" data-calnav="-1" aria-label="이전">‹</button>' +
            '<button type="button" class="calnav today" data-calnav="0">오늘</button>' +
            '<button type="button" class="calnav" data-calnav="1" aria-label="다음">›</button>' +
          '</span>' +
        '</div>' +
      '</div>';

    var rows = weeksArr.map(function (ws) {
      var cards = '';
      for (var i = 0; i < 7; i++) {
        var d = addDays(ws, i);
        var dow = d.getDay();
        var out = inMonth !== null && d.getMonth() !== inMonth;
        var isToday = d.getTime() === today.getTime();
        var list = byDay[ymdKey(d)] || [];
        var items = list.length
          ? '<ul class="cal-dc-list">' + list.map(function (l) {
              return '<li><button type="button" class="cal-dc-ev" data-goto="' + esc(l.id) +
                '" style="--dept:' + deptColor(l.dept) + '" title="' + esc(l.dept + ' · ' + l.title) + '">' +
                '<span class="cal-dc-t">' + esc(l.title) + '</span>' + dateTag(l) + '</button></li>';
            }).join('') + '</ul>'
          : '';
        cards += '<div class="cal-dc' + (isToday ? ' today' : '') + (out ? ' out' : '') + (list.length ? '' : ' empty') + '">' +
          '<div class="cal-dc-head">' +
            '<span class="cal-dc-name' + (dow === 0 ? ' sun' : dow === 6 ? ' sat' : '') + '">' + WEEKDAY[dow] + '</span>' +
            '<span class="cal-dc-date">' + (d.getMonth() + 1) + '/' + d.getDate() + '</span>' +
          '</div>' + items + '</div>';
      }
      return '<div class="cal-drow">' + cards + '</div>';
    }).join('');

    $('#calendar').className = 'calendar cards open';
    $('#calendar').innerHTML = head + rows;
  }

  // ── 방과후 · 문해력 · 업무 캘린더: 한 줄에 두고 모두 '주/월'. 하나만 펼쳐지며,
  //    같은 버튼을 다시 누르면 접힌다. (afterschool/munhae 는 iframe 으로 품는다)
  // ── 급식 당번: 2026학년도 2학기 급식지도교사 조별 당번표(11월). 다음 달 표가 나오면 아래 표에 줄만 더하면 됩니다.
  var MEAL = {};
  [
      ['2026-11-02','11조','김경희,길하나,장현석'],['2026-11-03','12조','김종대,이은주,이지은'],['2026-11-04','13조','허영주,전다윤,이보경'],['2026-11-05','9조','김정선,장용준,이수진'],['2026-11-06','10조','황혜원,홍진리,김효주'],
      ['2026-11-09','1조','정대명,이점희,김재홍'],['2026-11-10','2조','박민정,표정현,김동익'],['2026-11-11','3조','노종섭,권퀴리,김지현'],['2026-11-12','4조','이시영,오세윤,채경인'],['2026-11-13','5조','조혜진,도호영,사공걸'],
      ['2026-11-16','6조','한정희,여상척,손하경'],['2026-11-17','7조','하진미,이은숙,김지언'],['2026-11-18','8조','김명준,윤재욱,김슬기'],['2026-11-20','10조','황혜원,홍진리,김효주'],
      ['2026-11-23','11조','김경희,길하나,장현석'],['2026-11-24','12조','김종대,이은주,이지은'],['2026-11-25','13조','허영주,전다윤,이보경'],['2026-11-26','9조','김정선,장용준,이수진'],['2026-11-27','6조','한정희,여상척,손하경'],
      ['2026-11-30','1조','정대명,이점희,김재홍']
  ].forEach(function (r) { MEAL[r[0]] = { jo: r[1], names: r[2].split(',') }; });
  MEAL['2026-11-19'] = { note: '수학능력시험' };

  // 방과후·문해력·급식 당번의 기준 날짜. ‹ › 로 옮기고 '오늘'(null)로 돌아옵니다.
  var VANCHOR = { as: null, mh: null, meal: null };
  function vBase(v) { return VANCHOR[v] ? midnight(VANCHOR[v]) : midnight(new Date()); }
  function vAnchorStr(v) { return VANCHOR[v] ? ymdKey(VANCHOR[v]) : ''; }
  function mealMondayOf(d) { return addDays(midnight(d), -((d.getDay() + 6) % 7)); }
  function mealRange(scope) {
    var today = midnight(new Date()), base = vBase('meal'), mondays = [], title;
    if (scope === 'week') {
      var mon = mealMondayOf(base), fri = addDays(mon, 4);
      mondays = [mon];
      title = (mon.getMonth() + 1) + '/' + mon.getDate() + ' – ' + (fri.getMonth() + 1) + '/' + fri.getDate();
    } else {
      var yr = base.getFullYear(), mo = base.getMonth(), end = new Date(yr, mo + 1, 0);
      for (var m = mealMondayOf(new Date(yr, mo, 1)); m <= end; m = addDays(m, 7)) if (m.getMonth() === mo) mondays.push(new Date(m));
      title = yr + '년 ' + (mo + 1) + '월';
    }
    return { today: today, mondays: mondays, title: title };
  }
  var mealScope = 'week', mealTab = 'duty';
  function renderMeal(scope) {
    mealScope = scope;
    $('#mealQ').hidden = mealTab === 'menu';
    $('#mealSub').textContent = mealTab === 'menu' ? '매일의 급식 식단' : '급식지도교사 조별 당번';
    $$('.meal-tab').forEach(function (b) { b.classList.toggle('on', b.dataset.mt === mealTab); });
    if (mealTab === 'menu') renderMenu(scope); else renderDuty(scope);
  }
  function renderDuty(scope) {
    var rg = mealRange(scope), today = rg.today, mondays = rg.mondays, title = rg.title;
    var any = false, names = ['월', '화', '수', '목', '금'];
    var html = mondays.map(function (mon) {
      var cards = '';
      for (var i = 0; i < 5; i++) {
        var d = addDays(mon, i), e = MEAL[ymdKey(d)], cls = 'meal-day' + (d.getTime() === today.getTime() ? ' today' : '');
        var head = '<div class="meal-dh"><span class="meal-dn">' + names[i] + '</span><span class="meal-dd">' + (d.getMonth() + 1) + '/' + d.getDate() + '</span>' +
          (e && e.jo ? '<span class="meal-jo">' + esc(e.jo) + '</span>' : '') + '</div>';
        if (e && e.jo) {
          any = true;
          cards += '<div class="' + cls + '" data-names="' + esc(e.names.join(' ')) + '">' + head + '<div class="meal-names">' +
            e.names.map(function (n) { return '<span>' + esc(n) + '</span>'; }).join('') + '</div></div>';
        } else if (e && e.note) {
          any = true;
          cards += '<div class="' + cls + ' note">' + head + '<div class="meal-empty">' + esc(e.note) + '</div></div>';
        } else {
          cards += '<div class="' + cls + ' none">' + head + '<div class="meal-empty">당번표 없음</div></div>';
        }
      }
      var fri = addDays(mon, 4);
      return '<div class="meal-wk"><p class="meal-wklabel">' + (mon.getMonth() + 1) + '/' + mon.getDate() + ' - ' + (fri.getMonth() + 1) + '/' + fri.getDate() + '</p><div class="meal-grid">' + cards + '</div></div>';
    }).join('');
    $('#mealTitle').textContent = title;
    $('#mealBody').innerHTML = any ? html
      : '<p class="meal-msg">' + esc(title) + ' 급식 당번표는 아직 없습니다. 11월 당번표는 <b>다음달</b> 보기에서 볼 수 있어요.</p>';
    applyMealFilter();
  }
  function applyMealFilter() {
    var q = ($('#mealQ').value || '').trim();
    $$('.meal-day[data-names]').forEach(function (c) {
      var hit = !!q && c.dataset.names.indexOf(q) >= 0;
      c.classList.toggle('hit', hit); c.classList.toggle('dim', !!q && !hit);
      [].forEach.call(c.querySelectorAll('.meal-names span'), function (s) { s.classList.toggle('m', hit && s.textContent.indexOf(q) >= 0); });
    });
  }
  $('#mealQ').addEventListener('input', applyMealFilter);

  // ── 식단: 날짜별 목록(칼로리·알레르기 번호 같은 숫자는 빼고 음식 이름만).
  //    예) addMenu('2026-11-02', ['잡곡밥', '미역국', '제육볶음', '배추김치']);
  var MENU = {};
  function addMenu(date, items) { MENU[date] = items; }
  // 2026년 11월 영양소식 및 식단표(2026.10.30). 다음 달 표가 나오면 아래에 줄을 더하면 됩니다.
  var MENU_TEST = false;
  addMenu('2026-11-02', ['수수찹쌀밥', '쇠고기미역국', '김실파무침', '분모자주꾸미낙지볶음', '소시지계란말이', '배추김치', '오렌지']);
  addMenu('2026-11-03', ['꼬마김밥(진미&참치)', '팽이유부된장국(자율)', '꼬들단무지', '별튀김떡볶이', '닭안심꼬치', '배추김치', '단감']);
  addMenu('2026-11-04', ['전복톳밥', '도라지마늘쫑무침', '매콤어묵볶음', '고추장멸치볶음', '무말랭이김치', '페스츄리치아바타샌드위치']);
  addMenu('2026-11-05', ['칼슘강화밥', '사골짬뽕순대국밥', '스팸김치볶음', '계란후라이', '무석박지', '왁뿌볼']);
  addMenu('2026-11-06', ['찹쌀밥', '마라탕', '레몬크림새우', '군밤', '무색소단무지', '배추김치(자율)', '유산균음료(마시는 락)']);
  addMenu('2026-11-09', ['현미밥', '홍합맑은국', '돈육묵은지김치찜', '시금치무침', '에그토르티야', '파김치', '조각멜론']);
  addMenu('2026-11-10', ['찰흑미밥', '닭개장', '호박고지나물(자율)', '페퍼론돼지훈제', '갈치카레구이', '배추김치', '플리또주스(오렌지자몽)']);
  addMenu('2026-11-11', ['불닭마요덮밥', '맑은콩나물국', '취나물무침', '송정떡갈비', '백김치', '관새관꼬치', '휘낭시에빼빼로']);
  addMenu('2026-11-12', ['녹차카테킨쌀밥', '들기름막국수(미니)', '해물순두부찌개', '돼지두루치기', '배추김치', '파인애플', '상추쌈&쌈장']);
  addMenu('2026-11-13', ['친환경찰현미흑미밥', '돈육김치찌개', '닭새우찜', '따바오만두', '미역줄기볶음', '총각김치', '쫀득쿠키']);
  addMenu('2026-11-16', ['친환경오색찰현미밥', '들깨무채국', '구운가지무침', '주꾸미오이숙회', '몽골리안포크', '배추김치', '통통슈크림붕어빵']);
  addMenu('2026-11-17', ['찰흑미밥', '도토리묵국', '납작만두', '마고치킨', '배추김치', '귤', '오징어무침회']);
  addMenu('2026-11-18', ['단호박카레라이스', '김치어묵국', '세발나물무침(자율)', '양배추콘샐러드', '치즈폭포도카츠', '총각김치', '사과']);
  addMenu('2026-11-20', ['강황쌀밥', '한우갈비탕', '동전쥐포조림', '비름나물', '매콤닭목살구이', '석박지', '배']);
  addMenu('2026-11-23', ['수수찹쌀밥', '부대찌개', '연두부야채계란찜', '전남친순대/쌈장', '참조기순살강정', '칠리스치즈스틱', '배추김치']);
  addMenu('2026-11-24', ['찰옥수수알밥', '한우샤브샤브국', '베이컨감자채볶음', '오리불고기', '깻잎무쌈', '배추김치', '초코크레페']);
  addMenu('2026-11-25', ['유가네닭갈비볶음밥(미니)', '잠봉취나물 크림파스타', '우동국물', '고추바사삭돈카츠볼', '배추김치(자율)', '매실청에이드(제로탄산)', '모듬야채피클']);
  addMenu('2026-11-26', ['파로밥', '돈육달걀장조림', '브로콜리숙회', '카프레제샐러드', '큐브스테이크', '배추김치', '얼큰꽃게탕']);
  addMenu('2026-11-27', ['찹쌀기장밥', '얼큰한우국밥', '뉴진면안동찜닭', '오징어실채조림', '오이소박이', '배추김치', '바나나']);
  addMenu('2026-11-30', ['기장밥', '얼갈이배추된장국', '매운어묵떡찜', '돌나물무침', '돼지LA갈비구이', '배추김치', '아임감사즙']);
  addMenu('2026-12-01', ['발아현미밥', '쇠고기미역국', '동파육', '콩나물무침', '두부&볶음김치', '갓김치(자율)', '모짜치즈볼']);
  addMenu('2026-12-02', ['누룽지탕(자율)', '블랙알리오스테이크', '시지샐러드', '킹블랙타이거새우&로제파스타', '무말랭이김치', '사과', '오미자모듬피클']);
  addMenu('2026-12-03', ['오징어덮밥', '애호박김치국', '돈육두부조림', '백김치', '돌나물토마토유자샐러드', '또띠아고르곤졸라']);
  addMenu('2026-12-04', ['친환경오색현미밥', '짬뽕순두부찌개', '연근쫄조림', '시래기매운갈비찜', '명란계란말이', '배추김치', '파인애플']);
  addMenu('2026-12-07', ['차수수밥', '우동돈국밥', '방풍나물무침(자율)', '메밀전병', '매콤닭목살구이', '석박지', '청포도']);
  addMenu('2026-12-08', ['찰현미흑임자밥', '마파두부', '도토리묵참나물무침(자율)', '오색현미육원전', '배추김치', '닭곰탕', '멜론']);
  addMenu('2026-12-09', ['전주비빔밥', '미소된장국', '건파래볶음', '마라볶음', '배추김치', '질라또아이스크림']);
  addMenu('2026-12-10', ['친환경흑미밥', '꽃게탕', '숙주미나리무침(자율)', '오리불고기', '배추김치', '청파래샐러드까스&타르타르소스', '앙버터절편']);
  addMenu('2026-12-11', ['친환경잡곡밥', '참치김치찌개', 'LA갈비구이/파채', '머위대들깨볶음(자율)', '만두탕수', '무말랭이김치', '배추김치']);
  addMenu('2026-12-14', ['미니밥', '불닭전골', '시금치나물', '포테이토', '배추김치', '플레인탄산수']);
  addMenu('2026-12-15', ['클로렐라밥', '두부된장찌개', '갈치순살무조림', '취나물무침(자율)', '매콤어묵볶음', '하이팡구이', '배추김치']);
  addMenu('2026-12-16', ['짜장덮밥', '홍게한마리짬뽕', '하트단무지', '쫀쯔퀴바로우(부먹)', '배추김치', '골드키위']);
  addMenu('2026-12-17', ['찰옥수수알밥', '사골떡만두국', '진미채조림', '애호박버섯볶음', '직화간장불고기', '배추김치', '바나나']);
  addMenu('2026-12-18', ['귀리밥', '돈육메추리알장조림', '교동양념오뎅국', '오이꽃맛살샐러드', '유채나물무침(자율)', '봄바치킨(장각구이)', '배추김치', '제주감귤']);
  addMenu('2026-12-21', ['강황쌀밥', '한우맑은탕', '쥐포채무침', '부추겉절이(자율)', '불막창순대볶음', '쫀득참나물전', '석박지']);
  addMenu('2026-12-22', ['차조밥', '얼큰닭칼국수', '비엔나미트볼조림', '미나리무생채(자율)', '들기름묵은지김치볶음', '닭팽이버섯구이(자율)', '환정선st망고요거트찰떡']);
  addMenu('2026-12-23', ['마제덮밥', '맑은콩나물국', '크레미오이무침(자율)', '배추김치', '쪽파크림치즈베이글', '자몽주스']);
  addMenu('2026-12-24', ['불고기필라프', '매콤달콤떡볶이', '미소팽이국', '앙배추콘샐러드', '연어스테이크&홈스래디쉬소스', '크리스마스리스오란다']);
  addMenu('2026-12-28', ['곤드레밥', '맑은순두부계란국', '나비쥐포고추장볶음', '오이양파무침(자율)', '크리미마라로제상궈', '배추김치', '오뎅지']);
  addMenu('2026-12-29', ['우동국물', '야채달걀찜', '양배추샐러드', '오이피클', '삼겹살김치볶음밥', '연돈볼카츠/소스', '코코팡청귤에이드']);
  // 특이일(국 없는 날, 향토음식의 날, 휴업일 등) 안내
  var MENU_NOTE = {
    '2026-11-04': '국 없는 날(저나트륨)',
    '2026-11-11': '수요일은 다 먹는 날',
    '2026-11-17': '향토음식의 날',
    '2026-11-18': '수요일은 다 먹는 날',
    '2026-11-19': '재량휴업일',
    '2026-11-25': '수요일은 다 먹는 날'
  };

  function renderMenu(scope) {
    var rg = mealRange(scope), today = rg.today, any = false, names = ['월', '화', '수', '목', '금'];
    var html = rg.mondays.map(function (mon) {
      var cards = '';
      for (var i = 0; i < 5; i++) {
        var d = addDays(mon, i), list = MENU[ymdKey(d)], cls = 'meal-day' + (d.getTime() === today.getTime() ? ' today' : '');
        var head = '<div class="meal-dh"><span class="meal-dn">' + names[i] + '</span><span class="meal-dd">' + (d.getMonth() + 1) + '/' + d.getDate() + '</span></div>';
        var note = MENU_NOTE[ymdKey(d)], tag = note ? '<div class="meal-tag">' + esc(note) + '</div>' : '';
        if (list && list.length) {
          any = true;
          cards += '<div class="' + cls + '">' + head + tag + '<ul class="meal-menu">' +
            list.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul></div>';
        } else if (note) {
          any = true;
          cards += '<div class="' + cls + ' note">' + head + '<div class="meal-empty">' + esc(note) + '</div></div>';
        } else {
          cards += '<div class="' + cls + ' none">' + head + '<div class="meal-empty">식단 없음</div></div>';
        }
      }
      var fri = addDays(mon, 4);
      return '<div class="meal-wk"><p class="meal-wklabel">' + (mon.getMonth() + 1) + '/' + mon.getDate() + ' - ' + (fri.getMonth() + 1) + '/' + fri.getDate() + '</p><div class="meal-grid">' + cards + '</div></div>';
    }).join('');
    $('#mealTitle').textContent = rg.title;
    $('#mealBody').innerHTML = any ? (MENU_TEST ? '<p class="meal-test">※ 테스트 자료입니다 — 10월 식단을 11월 날짜에 맞춰 넣었습니다. 실제 11월 식단이 나오면 바뀝니다.</p>' : '') + html
      : '<p class="meal-msg">' + esc(rg.title) + ' 식단은 아직 등록되지 않았습니다. 준비되는 대로 안내됩니다.</p>';
  }
  $$('.meal-tab').forEach(function (b) {
    b.addEventListener('click', function () { mealTab = b.dataset.mt; renderMeal(mealScope); });
  });


  var EMBED = {
    as: { wrap: 'asWrap', frame: 'asFrame', page: 'afterschool.html', color: '#4f6ef7' },
    mh: { wrap: 'mhWrap', frame: 'mhFrame', page: 'munhae.html', color: '#0ea371' }
  };
  var CUR = { view: null, scope: null };

  function hideEmbed(which) { $('#' + EMBED[which].wrap).hidden = true; }
  function openEmbed(which, scope) {
    var m = EMBED[which], frame = $('#' + m.frame), anchor = vAnchorStr(which);
    if (!frame.getAttribute('src')) frame.setAttribute('src', m.page + '?embed=1&scope=' + scope + '&anchor=' + anchor + '&c=' + encodeURIComponent(m.color));
    else if (frame.contentWindow) frame.contentWindow.postMessage({ type: 'setScope', scope: scope, anchor: anchor }, '*');
    $('#' + m.wrap).hidden = false;
  }
  function closeCalendar() { if (state.cal) { state.cal = ''; renderCalendar(); } }

  function syncBars() {
    $$('.vpk').forEach(function (b) {
      b.classList.toggle('on', CUR.view === b.dataset.view && CUR.scope === b.dataset.scope);
    });
    // 펼쳐진 바와 그 아래 패널을 '연결선'으로 이어 주기 위한 표시.
    $$('.vbar').forEach(function (v) { v.classList.remove('open'); });
    if (CUR.view) {
      var btn = $('.vpk[data-view="' + CUR.view + '"]');
      var bar = btn && btn.closest('.vbar');
      if (bar) bar.classList.add('open');
    }
    $('#asWrap').classList.toggle('open', CUR.view === 'as');
    $('#mhWrap').classList.toggle('open', CUR.view === 'mh');
    $('#mealWrap').classList.toggle('open', CUR.view === 'meal');
  }
  function closeAllViews() {
    hideEmbed('as'); hideEmbed('mh'); closeCalendar(); $('#mealWrap').hidden = true;
    CUR = { view: null, scope: null };
    store(LS.openView, null);
    syncBars();
  }
  function openView(which, scope) {
    hideEmbed('as'); hideEmbed('mh'); $('#mealWrap').hidden = true;
    if (which !== 'cal') closeCalendar();
    if (which === 'cal') { state.cal = scope; renderCalendar(); }
    else if (which === 'meal') { renderMeal(scope); $('#mealWrap').hidden = false; }
    else openEmbed(which, scope);
    CUR = { view: which, scope: scope };
    store(LS.openView, which + ':' + scope);
    syncBars();
  }

  var embedsShown = false;
  function revealEmbeds() {
    if (embedsShown) return;
    embedsShown = true;
    $('#embedRow').hidden = false;
    var ov = store(LS.openView);
    if (ov) {
      var p = ov.split(':');
      var s2 = p[1] === 'month' ? 'month' : 'week';
      if (EMBED[p[0]] || p[0] === 'cal' || p[0] === 'meal') openView(p[0], s2);
    }
  }

  document.addEventListener('click', function (e) {
    var nb = e.target.closest('[data-vnav]');
    if (!nb) return;
    var v = nb.dataset.vnav, dir = Number(nb.dataset.dir);
    if (dir === 0) VANCHOR[v] = null;
    else {
      var sc = CUR.view === v ? CUR.scope : 'week', b = vBase(v);
      VANCHOR[v] = sc === 'month' ? new Date(b.getFullYear(), b.getMonth() + dir, 1) : addDays(b, 7 * dir);
    }
    if (CUR.view === v) {
      if (v === 'meal') renderMeal(CUR.scope); else openEmbed(v, CUR.scope);
    } else openView(v, 'week');
  });

  $('#calendar').addEventListener('click', function (e) {
    var b = e.target.closest('[data-calnav]');
    if (!b) return;
    var v = Number(b.dataset.calnav);
    if (v === 0) calToday(); else calShift(v);
  });

  // 주/월 버튼(바 + 캘린더 머리말). 머리말의 '숨기기'는 data-scope=hide.
  document.addEventListener('click', function (e) {
    var b = e.target.closest('.vpk, [data-view][data-scope]');
    if (!b || !b.dataset.view) return;
    var which = b.dataset.view, scope = b.dataset.scope;
    if (scope === 'hide') { closeAllViews(); return; }
    if (CUR.view === which && CUR.scope === scope) closeAllViews();
    else openView(which, scope);
  });

  // iframe 이 보낸 높이로 맞춰, 내용만큼 늘어나게 합니다.
  window.addEventListener('message', function (e) {
    var d = e.data || {};
    if (d && d.type === 'embedHeight' && d.id) {
      var f = document.getElementById(d.id);
      if (f) f.style.height = Math.max(120, d.h | 0) + 'px';
    }
  });

  // 일정에서 업무로 이동
  $('#calendar').addEventListener('click', function (e) {
    var b = e.target.closest('[data-goto]');
    if (!b) return;
    var id = b.dataset.goto;
    if (state.open.indexOf(id) < 0) state.open.push(id);
    renderBoard();
    var li = $('.item[data-id="' + id + '"]');
    if (li) {
      li.scrollIntoView({ block: 'center' });
      li.classList.add('flash');
      setTimeout(function () { li.classList.remove('flash'); }, 1200);
    }
  });

  /**
   * 보이는 목록이 달라지는 곳에서 부릅니다.
   * 캘린더도 보드와 같은 목록(visibleLinks)을 쓰므로 늘 함께 그려야 합니다.
   * 따로 부르면 필터를 바꿔도 캘린더만 옛 목록으로 남습니다.
   */
  function renderView() { renderCalendar(); renderBoard(); }

  function renderAll() { renderChips(); renderCalendar(); renderBoard(); renderAuth(); }

  /* ── 불러오기 ───────────────────────── */

  function bootstrap() {
    if (!API) return showSetupHelp();
    return api('bootstrap').then(applyBoot).catch(function (e) {
      var el = $('#state');
      el.className = 'state error';
      el.hidden = false;
      el.textContent = '데이터를 불러오지 못했습니다.\n' + e.message;
      revealEmbeds();
    });
  }

  /**
   * 서버가 준 전체 상태를 화면에 반영합니다.
   * Apps Script 왕복이 한 번에 1초 넘게 걸리므로, 로그인 응답에도
   * 같은 내용을 담아 보내 두 번 부르지 않게 했습니다.
   */
  function applyBoot(d) {
    // 보드가 준비되면 방과후·문해력 띠를 보여 줍니다(로딩 중 덩그러니 뜨지 않게).
    revealEmbeds();
      state.links = d.links || [];
      state.depts = d.depts || [];
      state.config = d.config || {};
      state.me = d.me || null;
      if (!state.me) store(LS.token, null);

      if (state.config.siteTitle) {
        setSiteTitle(state.config.siteTitle);
        document.title = state.config.siteTitle;
      }
      if (state.config.year) $('#siteYear').textContent = state.config.year;
      setNotice(state.config.notice);
      fillDeptSelects();
      renderDdays();
      renderAll();

      if (d.locked) {
        var lock = $('#state');
        lock.className = 'state';
        lock.hidden = false;
        lock.textContent = '링크를 보려면 로그인이 필요합니다.';
        if (!$('#dlgLogin').open) $('#dlgLogin').showModal();
      focusLogin();
        return;
      }
      applyHash();
      loadProgress();
      handleQuickAdd();
      if (state.me && state.me.mustChange) {
        // 초기 비밀번호는 모두가 아는 값이므로 바로 바꾸도록 안내합니다.
        setTimeout(openAccount, 400);
      }
  }

  // 수합 현황은 대상 시트를 여느라 느리므로 화면을 먼저 그린 뒤 따로 불러옵니다.
  function loadProgress() {
    if (!state.links.some(function (l) { return String(l.track).toUpperCase() === 'Y'; })) return;
    api('progress').then(function (d) {
      state.progress = d.progress || {};
      renderBoard();
    }).catch(function () { /* 현황 표시는 실패해도 본 화면에 영향을 주지 않습니다 */ });
  }

  /* 부서 전용 주소 (#연구부) — 카톡 등으로 부서별 링크를 뿌릴 때 씁니다. */
  function applyHash() {
    var raw = decodeURIComponent(location.hash.replace(/^#/, '')).trim();
    if (!raw) return;
    var known = ['all', 'fav', 'due', 'mine'].concat(state.depts);
    if (known.indexOf(raw) >= 0) { state.filter = raw; renderChips(); renderView(); }
  }
  window.addEventListener('hashchange', applyHash);

  /* 북마클릿으로 넘어온 ?add=1&url=..&title=.. 처리 */
  var pendingAdd = null;

  function openAddWith(seed) {
    openLinkForm({
      id: '', dept: myDepts()[0] || '', title: seed.title || '',
      url: seed.url || '', deadline: '', start: '', note: '', track: '', target: ''
    });
    $('#linkFormTitle').textContent = '업무 추가';
  }

  function handleQuickAdd() {
    var p = new URLSearchParams(location.search);
    if (p.get('add') !== '1') return;
    history.replaceState(null, '', location.pathname + location.hash);

    if (!state.me) {
      pendingAdd = { url: p.get('url') || '', title: p.get('title') || '' };
      toast('로그인하면 등록창이 열립니다');
      if (!$('#dlgLogin').open) $('#dlgLogin').showModal();
      focusLogin();
      return;
    }
    openAddWith({ url: p.get('url') || '', title: p.get('title') || '' });
  }

  function showSetupHelp() {
    var el = $('#state');
    el.className = 'state error';
    el.textContent =
      '아직 구글시트와 연결되지 않았습니다.\n\n' +
      'config.js 파일을 열어 apiUrl 에 Apps Script 웹앱 주소를 넣어 주세요.\n' +
      '자세한 방법은 저장소의 apps-script/설치안내.md 를 참고해 주세요.';
  }

  function fillDeptSelects() {
    var opts = state.depts.map(function (d) {
      return '<option value="' + esc(d) + '">' + esc(d) + '</option>';
    }).join('');
    $('#linkForm select[name=dept]').innerHTML = opts;
  }

  /* ── 이벤트 ───────────────────────── */

  function showErr(form, msg) {
    var el = $('[data-err]', form);
    if (!el) return;
    el.textContent = msg || '';
    el.hidden = !msg;
  }

  // 검색
  $('#q').addEventListener('input', function (e) {
    state.q = e.target.value;
    $('#qClear').hidden = !state.q;
    renderView();
  });
  $('#qClear').addEventListener('click', function () {
    $('#q').value = ''; state.q = ''; this.hidden = true; renderView(); $('#q').focus();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) {
      e.preventDefault(); $('#q').focus();
    }
  });

  // 부서 칩
  $('#chips').addEventListener('click', function (e) {
    var b = e.target.closest('[data-f]');
    if (!b) return;
    state.filter = b.dataset.f;
    // 주소창에도 반영해서 지금 보는 화면을 그대로 공유할 수 있게 합니다.
    history.replaceState(null, '',
      location.pathname + (state.filter === 'all' ? '' : '#' + encodeURIComponent(state.filter)));
    renderChips(); renderView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // 보드 안의 버튼들
  $('#board').addEventListener('click', function (e) {
    var el;
    if ((el = e.target.closest('[data-toggle]'))) {
      var tid = el.dataset.toggle;
      var at = state.open.indexOf(tid);
      if (at < 0) state.open.push(tid); else state.open.splice(at, 1);

      // 화면 전체를 다시 그리지 않고 해당 항목만 여닫습니다.
      var li = el.closest('.item');
      var panel = li.querySelector('.item-panel');
      var nowOpen = at < 0;
      li.classList.toggle('open', nowOpen);
      panel.hidden = !nowOpen;
      el.setAttribute('aria-expanded', String(nowOpen));
      return;
    }
    if ((el = e.target.closest('[data-move]'))) {
      moveItem(el.dataset.id, el.dataset.move);
      return;
    }
    if ((el = e.target.closest('[data-star]'))) {
      var on = toggleFav(el.dataset.star);
      el.classList.toggle('on', on);
      el.textContent = on ? '★' : '☆';
      if (state.filter === 'fav') renderView();
      return;
    }
    if ((el = e.target.closest('[data-copy]'))) {
      var link = state.links.filter(function (l) { return l.id === el.dataset.copy; })[0];
      if (link) copyText(link.url);
      return;
    }
    if ((el = e.target.closest('[data-share]'))) {
      copyText(location.origin + location.pathname + '#' + encodeURIComponent(el.dataset.share),
               el.dataset.share + ' 전용 주소를 복사했습니다');
      return;
    }
    if ((el = e.target.closest('[data-add]'))) { openLinkForm(null, el.dataset.add); return; }
    if ((el = e.target.closest('[data-restore]'))) {
      var rid = el.getAttribute('data-restore');
      var item = state.links.filter(function (x) { return x.id === rid; })[0];
      if (!item) return;
      var back = archivedFrom(item);
      var bare = String(item.title || '').replace(/^\[[^\]]+\]\s*/, '');
      if (!confirm('"' + bare + '"' + NL + NL + back + ' 로 되돌립니다.' + NL +
                   '그 부서 맨 위에 다시 놓습니다.')) return;

      el.disabled = true;
      api('restoreLink', { id: rid }).then(function (d) {
        state.links = d.links;
        renderAll();
        toast(d.restored + ' 로 되돌렸습니다');
      }).catch(function (err) {
        alert(err.message);
      }).then(function () { el.disabled = false; });
      return;
    }

    if ((el = e.target.closest('[data-edit]'))) {
      openLinkForm(state.links.filter(function (l) { return l.id === el.dataset.edit; })[0]);
      return;
    }
    if ((el = e.target.closest('[data-del]'))) {
      var target = state.links.filter(function (l) { return l.id === el.dataset.del; })[0];
      if (!target) return;
      if (!confirm('"' + target.title + '" 업무를 목록에서 지울까요?\n(연결된 구글시트 원본은 삭제되지 않습니다)')) return;
      api('deleteLink', { id: target.id }).then(function (d) {
        state.links = d.links; renderAll(); toast('삭제했습니다');
      }).catch(function (err) { toast(err.message, true); });
    }
  });

  function copyText(text, message) {
    var done = function () { toast(message || '주소를 복사했습니다'); };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else { fallback(); }
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('복사에 실패했습니다', true); }
      document.body.removeChild(ta);
    }
  }

  // 로그인 / 계정
  $('#authBtn').addEventListener('click', function () {
    if (state.me) { openAccount(); }
    else { showErr($('#loginForm'), ''); $('#dlgLogin').showModal(); focusLogin(); }
  });

  $('#loginForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target;
    showErr(f, '');
    // 세션이 실제로 붙은 것을 확인한 다음에 창을 닫습니다.
    // 먼저 닫아 버리면 세션 확인이 실패했을 때 아무 안내 없이 로그아웃 상태로 돌아갑니다.
    var ok = f.querySelector('button[value="ok"]');
    ok.disabled = true;
    ok.textContent = '확인 중…';

    // 로그인 응답에 목록까지 함께 오므로 bootstrap 을 또 부르지 않습니다.
    var remember = f.remember.checked;
    api('login', { name: f.name.value, password: f.password.value, remember: remember }).then(function (d) {
      store(LS.token, d.token);
      // 이름은 항상 기억합니다. 자동 로그인 여부는 다음에 창을 열 때 그대로 보여 줍니다.
      store(LS.name, String(d.me && d.me.name || f.name.value).trim());
      store(LS.remember, remember ? '1' : null);
      applyBoot(d);
    }).then(function () {
      if (!state.me) {
        throw new Error('로그인은 되었지만 세션을 확인하지 못했습니다.\n' +
                        '관리자에게 Apps Script 재배포가 필요한지 문의해 주세요.');
      }
      f.reset();
      $('#dlgLogin').close();
      toast(state.me.name + ' 선생님, 반갑습니다');
      if (pendingAdd) { var seed = pendingAdd; pendingAdd = null; openAddWith(seed); }
    }).catch(function (err) {
      store(LS.token, null);
      showErr(f, err.message);
    }).then(function () {
      ok.disabled = false;
      ok.textContent = '로그인';
    });
  });

  // 업무 추가 / 수정
  $('#fab').addEventListener('click', function () { openLinkForm(null, myDepts()[0]); });

  /** 이웃과 자리를 바꿉니다. 화면을 먼저 고치고 서버에 알립니다. */
  function moveItem(id, dir) {
    var item = state.links.filter(function (l) { return l.id === id; })[0];
    if (!item) return;

    var list = deptItems(item.dept);
    var at = list.map(function (l) { return l.id; }).indexOf(id);
    var to = dir === 'up' ? at - 1 : at + 1;
    if (to < 0 || to >= list.length) return;

    list.splice(to, 0, list.splice(at, 1)[0]);
    // 화면이 보는 값(sort 내림차순)을 새 순서에 맞춰 다시 매깁니다.
    list.forEach(function (l, i) { l.sort = (list.length - i) * 10; });
    renderBoard();

    api('reorder', { dept: item.dept, ids: list.map(function (l) { return l.id; }) })
      .then(function (d) { state.links = d.links; })
      .catch(function (err) {
        toast(err.message, true);
        bootstrap();          // 실패하면 서버 상태로 되돌립니다
      });
  }

  function openLinkForm(link, dept) {
    var f = $('#linkForm');
    f.reset(); showErr(f, ''); $('#urlHint').textContent = SHARE_HINT;

    var allowed = myDepts();
    $('#linkForm select[name=dept]').innerHTML = allowed.map(function (d) {
      return '<option value="' + esc(d) + '">' + esc(d) + '</option>';
    }).join('');

    if (link) {
      $('#linkFormTitle').textContent = '업무 수정';
      f.id.value = link.id;
      f.dept.value = link.dept;
      f.title.value = link.title;
      f.url.value = link.url;
      f.deadline.value = link.deadline || '';
      f.start.value = link.start || '';
      f.note.value = link.note || '';
      f.desc.value = link.desc || '';
      setAttached(link.files || []);
      f.track.checked = String(link.track).toUpperCase() === 'Y';
      f.target.value = link.target || '';
      hintFor(link.url);
    } else {
      $('#linkFormTitle').textContent = '업무 추가';
      f.id.value = '';
      setAttached([]);
      if (dept && allowed.indexOf(dept) >= 0) f.dept.value = dept;
    }
    syncTrackBox();
    hintFor(f.url.value);

    // 이미 등록된 업무이고, 창고에 있지 않을 때만 보냅니다.
    var box = archiveDept();
    if (!$('#dlgLink').open) $('#dlgLink').showModal();
    setTimeout(function () { (link ? f.title : f.url).focus(); }, 40);
  }

  /* ── 첨부파일 ───────────────────────── */

  var MAX_FILE_MB = 5;
  var MAX_FILES = 3;
  var attached = [];        // [{id, name, url}, ...]

  function renderAttach() {
    $('#attachList').innerHTML = attached.map(function (f, i) {
      return '<div class="attached">' +
        '<span class="clip" aria-hidden="true">📎</span>' +
        '<a class="grow" href="' + esc(f.url) + '" target="_blank" rel="noopener noreferrer">' +
          esc(f.name) + '</a>' +
        '<button type="button" class="tool" data-unattach="' + i + '"' +
          ' title="떼기" aria-label="' + esc(f.name) + ' 떼기">✕</button>' +
      '</div>';
    }).join('');

    var full = attached.length >= MAX_FILES;
    $('#attachPick').hidden = full;
    $('#attachFull').hidden = !full;
    $('#attachInput').value = '';
  }

  function setAttached(list) {
    attached = (list || []).slice(0, MAX_FILES);
    renderAttach();
  }

  $('#attachList').addEventListener('click', function (e) {
    var b = e.target.closest('[data-unattach]');
    if (!b) return;
    attached.splice(Number(b.dataset.unattach), 1);
    renderAttach();
  });

  $('#attachInput').addEventListener('change', function (e) {
    var picked = Array.prototype.slice.call(e.target.files || []);
    if (!picked.length) return;

    var f = $('#linkForm');
    showErr(f, '');

    var room = MAX_FILES - attached.length;
    if (picked.length > room) {
      showErr(f, room === 0
        ? '첨부는 ' + MAX_FILES + '개까지입니다. 먼저 하나를 떼어 주세요.'
        : '첨부는 ' + MAX_FILES + '개까지라 ' + room + '개만 올렸습니다.');
      picked = picked.slice(0, room);
    }

    var tooBig = picked.filter(function (x) { return x.size > MAX_FILE_MB * 1048576; });
    if (tooBig.length) {
      showErr(f, '"' + tooBig[0].name + '" 은 ' + (tooBig[0].size / 1048576).toFixed(1) + 'MB 로 너무 큽니다.\n' +
                 '첨부는 하나에 ' + MAX_FILE_MB + 'MB 이하만 됩니다. 큰 파일은 드라이브에 올리고 [링크 주소] 칸을 써 주세요.');
      picked = picked.filter(function (x) { return x.size <= MAX_FILE_MB * 1048576; });
    }
    if (!picked.length) { $('#attachInput').value = ''; return; }

    uploadEach(picked, 0);
  });

  /** 한 개씩 차례로 올립니다. 동시에 보내면 Apps Script 가 버거워합니다. */
  function uploadEach(list, i) {
    if (i >= list.length) {
      $('#attachBusy').hidden = true;
      renderAttach();
      return;
    }
    var file = list[i];
    var f = $('#linkForm');
    $('#attachBusy').hidden = false;
    $('#attachBusy').textContent =
      '올리는 중… ' + file.name + ' (' + (i + 1) + '/' + list.length + ')';

    var reader = new FileReader();
    reader.onload = function () {
      var data = String(reader.result).split(',')[1] || '';
      api('uploadFile', {
        dept: f.dept.value, name: file.name,
        mimeType: file.type || 'application/octet-stream', data: data
      }).then(function (d) {
        attached.push(d.file);
        renderAttach();
        uploadEach(list, i + 1);
      }).catch(function (err) {
        $('#attachBusy').hidden = true;
        showErr(f, err.message);
        renderAttach();
      });
    };
    reader.onerror = function () {
      $('#attachBusy').hidden = true;
      showErr(f, '"' + file.name + '" 을 읽지 못했습니다.');
    };
    reader.readAsDataURL(file);
  }

  function syncTrackBox() {
    $('.track-target').hidden = !$('#linkForm').track.checked;
  }
  $('#linkForm').track.addEventListener('change', syncTrackBox);

  $('#linkForm').url.addEventListener('input', function (e) { hintFor(e.target.value); });

  function hintFor(url) {
    var hint = $('#urlHint');
    if (!String(url || '').trim()) {
      hint.textContent = SHARE_HINT + NL + '📌 비워 두면 링크 없이 업무만 등록됩니다';
      return;
    }
    var t = detectType(url);
    var line = (TYPE_ICON[t] || '🔗') + ' ' + (TYPE_LABEL[t] || '웹 페이지') + ' 링크로 등록됩니다';
    // 구글시트일 때는 공유 설정을 한 번 더 짚어 줍니다. 여기서 가장 많이 막힙니다.
    hint.textContent = t === 'sheet' ? line + NL + SHARE_HINT : line;
  }

  $('#linkForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target;
    showErr(f, '');
    // 시작일·마감일을 둘 다 넣었는데 순서가 뒤집혔으면 미리 잡아 줍니다.
    if (f.start.value && f.deadline.value && f.start.value > f.deadline.value) {
      return showErr(f, '시작일이 마감일보다 늦습니다. 날짜를 확인해 주세요.');
    }
    api('saveLink', {
      link: {
        id: f.id.value, dept: f.dept.value, title: f.title.value.trim(),
        url: f.url.value.trim(), deadline: f.deadline.value, start: f.start.value, note: f.note.value.trim(),
        desc: f.desc.value.trim(), track: f.track.checked, target: f.target.value,
        files: attached
      }
    }).then(function (d) {
      state.links = d.links;
      $('#dlgLink').close();
      renderAll();
      toast(f.id.value ? '수정했습니다' : '업무를 추가했습니다');
      loadProgress();
    }).catch(function (err) { showErr(f, err.message); });
  });

  /** 로그인 창을 열면 지난번 이름과 자동 로그인 여부를 채우고, 빈 칸에 커서를 둡니다. */
  function focusLogin() {
    var f = $('#loginForm');
    if (!f.name.value.trim()) f.name.value = store(LS.name) || '';
    f.remember.checked = store(LS.remember) === '1';
    setTimeout(function () {
      (f.name.value.trim() ? f.password : f.name).focus();
    }, 50);
  }


  /* 비밀번호 재설정 — 등록된 이메일로 코드를 받아 새로 정합니다. */
  $('#forgotBtn').addEventListener('click', function () {
    var ask = $('#resetAskForm'), doIt = $('#resetDoForm');
    ask.reset(); doIt.reset();
    showErr(ask, ''); showErr(doIt, '');
    ask.hidden = false; doIt.hidden = true;
    ask.querySelector('[name=name]').value = $('#loginForm').name.value.trim();
    $('#dlgLogin').close();
    $('#dlgReset').showModal();
  });

  $('#resetAskForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target;
    showErr(f, '');
    var btn = f.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = '보내는 중…';

    api('requestReset', { name: f.querySelector('[name=name]').value.trim() }).then(function (d) {
      $('#resetSent').textContent = d.sentTo + ' 로 코드를 보냈습니다. 메일함을 확인해 주세요.';
      f.hidden = true;
      $('#resetDoForm').hidden = false;
      $('#resetDoForm').code.focus();
    }).catch(function (err) {
      showErr(f, err.message);
    }).then(function () {
      btn.disabled = false; btn.textContent = '코드 받기';
    });
  });

  $('#resetDoForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target;
    showErr(f, '');
    if (f.next.value !== f.confirm.value) return showErr(f, '새 비밀번호가 서로 다릅니다.');

    var btn = f.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = '바꾸는 중…';

    api('confirmReset', {
      name: $('#resetAskForm').querySelector('[name=name]').value.trim(),
      code: f.code.value.trim(),
      next: f.next.value
    }).then(function (d) {
      store(LS.token, d.token);
      applyBoot(d);
      $('#dlgReset').close();
      toast('비밀번호를 바꾸고 로그인했습니다');
    }).catch(function (err) {
      showErr(f, err.message);
    }).then(function () {
      btn.disabled = false; btn.textContent = '비밀번호 바꾸기';
    });
  });

  // 내 이메일 저장
  $('#emailForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target;
    showErr(f, '');
    var done = busy(f.querySelector('button[type=submit]'), '저장 중…');
    api('saveMyEmail', { email: f.email.value.trim() }).then(function (d) {
      state.me = d.me;
      renderAll();
      toast(d.me.email ? '이메일을 저장했습니다. 이제 업무를 추가하실 수 있습니다' : '이메일을 지웠습니다');
    }).catch(function (err) {
      showErr(f, err.message);
    }).then(done);
  });

  $$('[data-close]').forEach(function (b) {
    b.addEventListener('click', function () { $('#' + b.dataset.close).close(); });
  });

  $('#goEmail').addEventListener('click', function () {
    openAccount();
    setTimeout(function () {
      var box = $('#emailForm');
      box.scrollIntoView({ block: 'center' });
      box.email.focus();
    }, 120);
  });

  // 내 계정
  function openAccount() {
    var me = state.me;
    $('#emailForm').email.value = me.email || '';
    showErr($('#emailForm'), '');
    $('#acctName').textContent = me.name;
    $('#acctRole').textContent = me.top ? '최고관리자 (전체 부서)'
      : me.role === 'admin' ? '관리자 (전체 부서)' : '부서 담당';
    showErr($('#pwForm'), '');
    $('#pwForm').reset();
    $('#firstLogin').hidden = !me.mustChange;
    if (me.mustChange) $('#pwForm').current.value = '2026';

    renderMyDepts();

    var isAdmin = me.role === 'admin';
    $('#ddaySection').hidden = !isAdmin;
    if (isAdmin) {
      $('#ddayForm').reset();
      showErr($('#ddaySection'), '');
      renderDdayList();
    }
    $('#adminPane').hidden = !isAdmin;
    if (isAdmin) loadUsers();

    // 띠 공지는 관리자만이 아니라 선생님 누구나 올릴 수 있습니다.
    $('#noticePane').hidden = false;
    fillNoticePane();

    $('#dlgAccount').showModal();
  }

  /* 내가 맡은 부서 — 눌러서 넣고, 다시 눌러서 뺍니다. */
  function renderMyDepts() {
    var mine = myOwnDepts();
    $('#myDepts').innerHTML = state.depts.map(function (d) {
      var on = mine.indexOf(d) >= 0;
      return '<button class="pick' + (on ? ' on' : '') + '" type="button" data-dept="' + esc(d) + '"' +
        ' aria-pressed="' + on + '" style="--dept:' + deptColor(d) + '">' + esc(d) + '</button>';
    }).join('');

    $('#pickAll').textContent = mine.length === state.depts.length ? '모두 해제' : '모두 선택';

    $('#myDeptsNote').textContent = state.me && state.me.role === 'admin'
      ? '관리자는 고르지 않아도 모든 부서를 편집할 수 있습니다.'
      : (mine.length ? '고른 부서: ' + mine.join(', ') : '아직 고른 부서가 없습니다.');
  }

  /** 관리자여도 "직접 고른 부서"만 돌려줍니다. (myDepts 는 편집 권한 기준) */
  function myOwnDepts() {
    if (!state.me) return [];
    return String(state.me.dept || '').split(',')
      .map(function (s) { return s.trim(); }).filter(Boolean);
  }

  /** 고른 부서를 저장합니다. 응답을 기다리지 않고 먼저 칠하고, 실패하면 되돌립니다. */
  function saveDepts(list) {
    var before = state.me.dept;
    state.me.dept = list.join(', ');
    renderMyDepts();

    api('saveMyDepts', { depts: list }).then(function (d) {
      state.me = d.me;
      renderMyDepts();
      renderAll();
    }).catch(function (err) {
      state.me.dept = before;
      renderMyDepts();
      toast(err.message, true);
    });
  }

  $('#myDepts').addEventListener('click', function (e) {
    var b = e.target.closest('[data-dept]');
    if (!b) return;

    var mine = myOwnDepts();
    var at = mine.indexOf(b.dataset.dept);
    if (at < 0) mine.push(b.dataset.dept); else mine.splice(at, 1);
    saveDepts(mine);
  });

  // 한 번에 전부 고르거나 전부 뺍니다.
  $('#pickAll').addEventListener('click', function () {
    saveDepts(myOwnDepts().length === state.depts.length ? [] : state.depts.slice());
  });

  /* ── 상단 일정(D-day) 관리 ───────────────────────── */

  function ymd(date) {
    return date.getFullYear() + '-' +
      ('0' + (date.getMonth() + 1)).slice(-2) + '-' +
      ('0' + date.getDate()).slice(-2);
  }

  function renderDdayList() {
    var items = parseDdays(state.config.dday);
    $('#ddayList').innerHTML = items.map(function (d, i) {
      return '<div class="attached">' +
        '<b class="grow">' + esc(d.label) + '</b>' +
        '<span class="dday-date">' + ymd(d.date) + '</span>' +
        '<span class="dday-fx">' + esc(FX_LABEL[d.fx] || '효과 없음') + '</span>' +
        '<button type="button" class="tool" data-ddel="' + i + '" title="빼기" aria-label="' +
          esc(d.label) + ' 빼기">✕</button>' +
      '</div>';
    }).join('') || '<p class="hint">아직 등록한 일정이 없습니다.</p>';
  }

  /** 목록을 한 줄짜리 설정값으로 담아 저장합니다. */
  function saveDdays(items) {
    var one = items.map(function (d) {
      return d.label + '=' + ymd(d.date) + (d.fx ? '@' + d.fx : '');
    }).join(', ');
    return api('saveConfig', { config: { dday: one } }).then(function (r) {
      state.config = r.config;
      renderDdayList();
      renderDdays();
    });
  }

  /* ── 맨 위 띠 공지 ─────────────────────── */

  var NOTICE_MAX = 120;

  function noticeCount() {
    var n = $('#noticeForm').notice.value.trim().length;
    $('#noticeCount').textContent = n + ' / ' + NOTICE_MAX + '자';
  }

  function fillNoticePane() {
    var f = $('#noticeForm');
    showErr($('#noticePane'), '');
    f.notice.value = state.config.notice || '';
    noticeCount();

    // 누구나 고칠 수 있으니, 지금 걸린 글을 누가 언제 올렸는지 밝혀 둡니다.
    var by = String(state.config.noticeBy || '').trim();
    var at = String(state.config.noticeAt || '').trim().slice(0, 10);
    $('#noticeBy').textContent = by ? by + ' 선생님이 올림' + (at ? ' · ' + at : '') : '';
  }

  $('#noticeForm').addEventListener('input', noticeCount);

  function saveNotice(text, btn) {
    var pane = $('#noticePane');
    showErr(pane, '');
    var done = busy(btn, text ? '올리는 중…' : '지우는 중…');
    return api('saveNotice', { notice: text }).then(function (d) {
      state.config = d.config;
      setNotice(state.config.notice);
      fillNoticePane();
      toast(text ? '띠에 올렸습니다' : '띠 공지를 지웠습니다');
    }).catch(function (err) {
      showErr(pane, err.message);
    }).then(done);
  }

  $('#noticeForm').addEventListener('submit', function (e) {
    e.preventDefault();
    saveNotice(e.target.notice.value, e.target.querySelector('button[type=submit]'));
  });

  $('#noticeClear').addEventListener('click', function () {
    if (!String(state.config.notice || '').trim()) { $('#noticeForm').notice.value = ''; noticeCount(); return; }
    if (!confirm('맨 위 띠 공지를 지웁니다.' + NL + '모든 선생님 화면에서 사라집니다.')) return;
    saveNotice('', this);
  });

  $('#ddayForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target;
    showErr($('#ddaySection'), '');

    var label = f.label.value.trim();
    var date = f.date.value;
    if (!label || !date) return showErr($('#ddaySection'), '이름과 날짜를 모두 넣어 주세요.');

    var items = parseDdays(state.config.dday);
    items.push({
      label: label, fx: f.fx.value,
      date: new Date(date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10))
    });
    items.sort(function (a, b) { return a.date - b.date; });

    var done = busy(f.querySelector('button[type=submit]'), '추가 중…');
    saveDdays(items).then(function () {
      f.reset();
      f.label.focus();
      toast('일정을 추가했습니다');
    }).catch(function (err) {
      showErr($('#ddaySection'), err.message);
    }).then(done);
  });

  $('#ddayList').addEventListener('click', function (e) {
    var b = e.target.closest('[data-ddel]');
    if (!b) return;
    var items = parseDdays(state.config.dday);
    items.splice(Number(b.dataset.ddel), 1);
    saveDdays(items).then(function () { toast('일정을 뺐습니다'); })
      .catch(function (err) { showErr($('#ddaySection'), err.message); });
  });

  $('#acctClose').addEventListener('click', function () { $('#dlgAccount').close(); });

  $('#logoutBtn').addEventListener('click', function () {
    store(LS.token, null);
    state.me = null;
    $('#dlgAccount').close();
    bootstrap().then(function () { toast('로그아웃했습니다'); });
  });

  $('#pwForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target;
    showErr(f, '');
    if (f.next.value !== f.confirm.value) return showErr(f, '새 비밀번호가 서로 다릅니다.');
    api('changePassword', { current: f.current.value, next: f.next.value }).then(function (d) {
      store(LS.token, d.token);
      state.me = d.me;
      f.reset();
      $('#dlgAccount').close();
      $('#firstLogin').hidden = true;
      toast('비밀번호를 변경했습니다');
    }).catch(function (err) { showErr(f, err.message); });
  });

  function loadUsers() {
    $('#userList').innerHTML = '<p class="hint">불러오는 중…</p>';
    api('listUsers').then(function (d) {
      state.users = d.users || [];
      renderUsers();
    }).catch(function (err) {
      // 목록이 그냥 비어 보이면 원인을 알 수 없으므로 자리에 사유를 적습니다.
      $('#userList').innerHTML = '<p class="hint err-inline">명단을 불러오지 못했습니다.<br>' + esc(err.message) + '</p>';
    });
  }

  /** 최근 로그인 — 날짜와 함께 "오늘/어제/N일 전"을 덧붙입니다. */
  function loginAgo(text) {
    if (!text) return '<span class="never">기록 없음</span>';
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(text));
    if (!m) return esc(text);

    var then = new Date(+m[1], +m[2] - 1, +m[3]);
    var today = new Date();
    today = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    var days = Math.round((today - then) / 86400000);
    var ago = days <= 0 ? '오늘' : days === 1 ? '어제' : days + '일 전';

    return esc(String(text).slice(2)) + ' <span class="ago">' + ago + '</span>';
  }

  function renderUsers() {
    if (!state.users.length) {
      $('#userList').innerHTML =
        '<p class="hint">교직원 명단이 비어 있습니다. teachers 시트를 확인해 주세요.</p>';
      return;
    }
    var joined = state.users.filter(function (u) { return u.joined; }).length;

    $('#userList').innerHTML =
      '<div class="uhead"><span>아이디</span><span>접속시간</span>' +
        '<span title="비밀번호 초기화">초기화</span><span title="계정 삭제">삭제</span></div>' +
      state.users.map(function (u) {
        // 아직 한 번도 로그인하지 않은 분은 되돌리거나 지울 계정이 없습니다.
        var tools = u.joined
          ? '<button class="tool" type="button" data-reset="' + esc(u.name) + '" title="비밀번호 초기화">↺</button>' +
            (u.top ? '<span class="tool" aria-hidden="true"></span>'
                   : '<button class="tool" type="button" data-udel="' + esc(u.name) + '" title="계정 삭제">🗑</button>')
          : '<span class="tool" aria-hidden="true"></span><span class="tool" aria-hidden="true"></span>';

        return '<div class="urow' + (u.joined ? '' : ' pending') + '">' +
          '<span class="uname">' + esc(u.name) +
            (u.top ? '<span class="badge top">최고관리자</span>'
                   : u.role === 'admin' ? '<span class="badge">관리자</span>' : '') +
            (u.joined && u.mustChange ? '<span class="badge warn">초기 비번</span>' : '') +
            (u.joined && !u.email ? '<span class="badge warn">메일 없음</span>' : '') +
            '<span class="udept">' + esc(u.dept || '부서 없음') + '</span>' +
          '</span>' +
          '<span class="ulast">' +
            (u.joined ? loginAgo(u.lastLogin) : '<span class="never">미가입</span>') +
          '</span>' + tools +
        '</div>';
      }).join('') +
      '<p class="hint utotal">전체 ' + state.users.length + '명 중 ' + joined + '명 가입</p>';
  }

  $('#userList').addEventListener('click', function (e) {
    var el;
    if ((el = e.target.closest('[data-reset]'))) {
      if (!confirm(el.dataset.reset + ' 선생님의 비밀번호를 2026 으로 초기화할까요?')) return;
      api('resetPassword', { name: el.dataset.reset })
        .then(function () { loadUsers(); toast('초기화했습니다 (비밀번호 2026)'); })
        .catch(function (err) { toast(err.message, true); });
    }
    if ((el = e.target.closest('[data-udel]'))) {
      if (!confirm(el.dataset.udel + ' 선생님 계정을 삭제할까요?')) return;
      api('deleteUser', { name: el.dataset.udel })
        .then(function (d) { state.users = d.users; renderUsers(); toast('삭제했습니다'); })
        .catch(function (err) { toast(err.message, true); });
    }
  });

  /*
   * 대화상자 바깥을 눌러 닫기.
   *
   * click 만 보면 안 됩니다. 입력칸 안에서 글자를 끌어 선택하다가 손을 바깥에서
   * 떼거나, 스크롤 막대를 잡아 끌 때도 click 의 target 이 대화상자가 되어
   * 창이 닫혀 버립니다. 그래서 "누르기 시작한 곳"까지 함께 봅니다.
   */
  $$('.dlg').forEach(function (d) {
    var startedOutside = false;
    d.addEventListener('pointerdown', function (e) { startedOutside = (e.target === d); });
    d.addEventListener('click', function (e) {
      if (startedOutside && e.target === d) d.close();
      startedOutside = false;
    });
  });

  // 테마
  function applyTheme(t) {
    if (t) document.documentElement.setAttribute('data-theme', t);
    else document.documentElement.removeAttribute('data-theme');
    // 방과후·문해력 패널(iframe)도 같은 밝기로 맞춥니다.
    ['asFrame', 'mhFrame'].forEach(function (id) {
      var f = document.getElementById(id);
      try { if (f && f.contentWindow) f.contentWindow.postMessage({ type: 'theme', theme: t || null }, '*'); } catch (e) {}
    });
  }
  applyTheme(store(LS.theme));
  $('#themeBtn').addEventListener('click', function () {
    var cur = document.documentElement.getAttribute('data-theme');
    var dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    var next = cur ? (cur === 'dark' ? 'light' : null) : (dark ? 'light' : 'dark');
    store(LS.theme, next);
    applyTheme(next);
  });

  // 시작
  bootstrap();

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    // 이미 서비스 워커가 붙어 있던 화면이라면, 새 버전이 자리를 넘겨받는 순간
    // 한 번만 새로고침해 고쳐진 화면을 바로 보여 줍니다.
    // (처음 방문은 controller 가 없으므로 새로고침하지 않습니다)
    if (navigator.serviceWorker.controller) {
      var reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (reloaded) return;
        reloaded = true;
        location.reload();
      });
    }
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }
})();
