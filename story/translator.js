/* ============================================================================
   Arknights Story Reader — модуль перевода слов и фраз (v3)
   Самодостаточная надстройка над читалкой: механику story.js не меняет.
   Подключение: перед </body> в story/index.html добавить
     <script src="translator.js"></script>
   Цепочка перевода:
     слово:   глоссарий (glossary.json) -> офлайн-словарь (dict/en-ru-*.json)
              -> Google (gtx) -> MyMemory
     фраза:   Google (gtx) -> MyMemory
   Офлайн-словарь собран из двуязычных данных MUSE (Conneau et al.,
   источник — открытые данные, в т.ч. Wiktionary), разбит по буквам.
   ============================================================================ */
(function () {
  "use strict";

  /* Работает на странице читалки: /story/, /story/ или /story/index.html */
  if (!/(^|\/)story(\/|$)/.test(location.pathname)) return;

  /* ----------------------------------------------------------------- настройки */
  var LONGTAP_MS = 450;          // порог лонгтапа
  var MOVE_TOLERANCE = 12;       // px: сдвиг больше этого = скролл, не тап
  var MYMEMORY = "https://api.mymemory.translated.net/get?q={Q}&langpair=en|ru";
  var GTX = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=ru&dt=t&dt=bd&q={Q}";
  var DICT_PREFIX = "dict/en-ru-";  // относительно папки story/
  var CACHE_KEY = "akTrans_cache_v2";
  var BOOK_KEY = "akTrans_wordbook_v1";

  /* базовый глоссарий — страховка, если glossary.json не загрузился.
     полный и обновляемый глоссарий лежит в story/glossary.json */
  var GLOSSARY_INLINE = {
    "terra": { ru: "Терра", tag: "термин игры", note: "Мир игры: планета, где стихийные бедствия вынуждают людей жить в мобильных городах." },
    "originium": { ru: "Ориджиниум", tag: "термин игры", note: "Минерал — источник энергии и всех технологий Терры. При контакте вызывает орипатию." },
    "oripathy": { ru: "Орипатия", tag: "термин игры", note: "Неизлечимая болезнь, вызванная контактом с Ориджиниумом. Постепенно кристаллизирует тело." },
    "the infected": { ru: "Заражённые", tag: "термин игры", note: "Носители орипатии. Подвергаются дискриминации и изоляции по всему миру Терры." },
    "infected": { ru: "Заражённые", tag: "термин игры", note: "Носители орипатии. Подвергаются дискриминации и изоляции по всему миру Терры." },
    "reunion": { ru: "Реюнион", tag: "термин игры", note: "Движение заражённых, борющихся с притеснениями. Известно радикальными методами." },
    "reunion movement": { ru: "Движение «Реюнион»", tag: "термин игры", note: "Движение заражённых, борющихся с притеснениями. Известно радикальными методами." },
    "rhodes island": { ru: "Родос-Айленд", tag: "термин игры", note: "Фармацевтическая компания и одноимённый корабль; лечит орипатию и защищает заражённых." },
    "doctor": { ru: "Доктор", tag: "персонаж", note: "Главный герой: стратег Родос-Айленда, проснувшийся без памяти о прошлом." },
    "kal'tsit": { ru: "Кальцит", tag: "персонаж", note: "Глава медицинской службы Родос-Айленда. Одна из старейших фигур в мире Терры." },
    "amiya": { ru: "Амия", tag: "персонаж", note: "Юный лидер Родос-Айленда, носитель дара Пророка и лидерство над оперативниками." },
    "catastrophe": { ru: "Катастрофа", tag: "термин игры", note: "Стихийное бедствие, притягиваемое скоплениями Ориджиниума. Уничтожает целые регионы." },
    "catastrophe messenger": { ru: "Предвестник Катастрофы", tag: "термин игры", note: "Тот, кто предсказывает движение Катастроф и предупреждает города об угрозе." },
    "prts": { ru: "ПРТС", tag: "термин игры", note: "ИИ-система Родос-Айленда: управление кораблём, анализ данных, связь." },
    "lungmen": { ru: "Лунгмен", tag: "место", note: "Мегаполис-государство; место многих событий сюжета." },
    "ursus": { ru: "Урсус", tag: "место", note: "Империя Урсус — северное государство, отсылка к Российской империи." },
    "victoria": { ru: "Виктория", tag: "место", note: "Мощное государство Терры, отсылка к Британской империи." },
    "leithanien": { ru: "Лейтания", tag: "место", note: "Государство с сильной магической традицией, отсылка к Австро-Венгрии и Германии." },
    "kazimierz": { ru: "Казимеж", tag: "место", note: "Рыцарское государство, отсылка к Польше." },
    "laterano": { ru: "Латерано", tag: "место", note: "Теократическое государство, отсылка к Ватикану." },
    "sarkaz": { ru: "Сарказ", tag: "термин игры", note: "Раса, издревле живущая войной; разбросанные племена и наёмники." },
    "operator": { ru: "Оперативник", tag: "термин игры", note: "Сотрудник Родос-Айленда, выполняющий боевые и исследовательские задачи." },
    "prophet": { ru: "Пророк", tag: "термин игры", note: "Обладатель редкого дара предвидения, связанного с судьбой Терры." }
  };

  /* удалённый глоссарий (glossary.json) */
  var glossaryRemote = null, glossaryLoading = null;
  function loadGlossary() {
    if (glossaryRemote !== null) return Promise.resolve(glossaryRemote);
    if (glossaryLoading) return glossaryLoading;
    glossaryLoading = fetchTimeout("glossary.json", 15000)
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        glossaryRemote = j || null;
        glossaryLoading = undefined;
        return glossaryRemote;
      })
      .catch(function () {
        glossaryRemote = null;
        glossaryLoading = undefined;
        return null;
      });
    return glossaryLoading;
  }
  function glossaryEntry(text) {
    var key = text.trim().toLowerCase();
    return loadGlossary().then(function (g) {
      if (g && g[key]) return g[key];
      return GLOSSARY_INLINE[key] || null;
    });
  }

  /* ------------------------------------------------------------------- стили */
  var css = [
    "#akPop{position:fixed;z-index:99999;max-width:320px;min-width:160px;",
      "background:rgba(24,26,32,.96);color:#eee;border:1px solid rgba(255,255,255,.18);",
      "border-radius:10px;padding:10px 12px;font-size:14px;line-height:1.4;",
      "box-shadow:0 6px 24px rgba(0,0,0,.45);display:none;}",
    "#akPop .ak-head{display:flex;align-items:center;gap:6px;}",
    "#akPop .ak-word{font-weight:600;font-size:15px;}",
    "#akPop .ak-trans{color:#9fd6a5;margin-top:4px;white-space:pre-wrap;max-height:50vh;overflow:auto;}",
    "#akPop .ak-more{background:none;border:none;color:#7ab7d6;font-size:12px;padding:2px 0;cursor:pointer;text-align:left;}",
    "#akPop .ak-more:active{color:#9dbfd4;}",
    /* звуковые эффекты: кнопка без имени файла — иконка вместо строки с именем */
    ".soundBtn .fileName{display:none;}",
    ".soundBtn{--btn-size:1.7rem;}",
    "#akPop .ak-note{color:#cfcfcf;font-size:12px;margin-top:4px;white-space:pre-wrap;}",
    "#akPop .ak-tag{display:inline-block;background:#3d5a80;color:#fff;font-size:10px;",
      "padding:1px 6px;border-radius:8px;margin-top:6px;}",
    "#akPop .ak-tag.person{background:#8a4f5d;}",
    "#akPop .ak-tag.place{background:#5d7d3d;}",
    "#akPop .ak-add{margin-left:auto;background:#2f6f4f;color:#fff;border:0;border-radius:6px;",
      "padding:3px 8px;font-size:12px;cursor:pointer;white-space:nowrap;}",
    "#akPop .ak-add.saved{background:#555;cursor:default;}",
    "#akPop .ak-err{color:#e8a08a;}",
    "#akPop .ak-src{color:#8aa;font-size:10px;margin-top:4px;}",
    "#akPop .ak-pos{color:#7ab7d6;font-size:12px;margin-top:2px;}",
    "#akPop .ak-pos b{font-weight:600;color:#9dbfd4;}",
    /* на тексте читалки запрещаем системные всплывашки и подсветку при тапе */
    "#storyDisp .text, #storyDisp .interactable-text, #akReadCustom, #akReadCustom *{",
      "-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;}",
    /* но машинное выделение текста сюжета оставляем включённым (мышь) */
    "#storyDisp .text, #storyDisp .interactable-text{user-select:text;-webkit-user-select:text;}",
    /* на сенсорных устройствах системное выделение выключаем полностью:
       иначе лонгтап запускает выделение браузера, а pointercancel обрывает жест */
    "@media (hover: none) and (pointer: coarse){",
      "#storyDisp, #storyDisp *, #akReadCustom, #akReadCustom *, #akCustomBox{",
        "user-select:none !important;-webkit-user-select:none !important;}",
    "}",
    /* выделение фразы пальцем/мышью */
    "#storyDisp .ak-phrase, #akReadCustom .ak-phrase{background:rgba(63,145,96,.35);border-radius:3px;}",
    /* плавающие кнопки модуля */
    "#akFab{position:fixed;z-index:99998;bottom:14px;right:14px;display:flex;flex-direction:column;gap:8px;}",
    "#akFab button{background:rgba(24,26,32,.9);color:#eee;border:1px solid rgba(255,255,255,.25);",
      "border-radius:20px;padding:8px 12px;font-size:13px;cursor:pointer;box-shadow:0 3px 10px rgba(0,0,0,.4);}",
    /* панель словарика */
    "#akBookPanel{position:fixed;z-index:99999;left:0;right:0;bottom:0;max-height:45vh;overflow:auto;",
      "background:rgba(24,26,32,.97);color:#eee;border-top:2px solid rgba(255,255,255,.2);",
      "padding:12px 16px 20px;display:none;}",
    "#akBookPanel h3{margin:0 0 8px;font-size:15px;}",
    "#akBookPanel .ak-entry{display:flex;gap:8px;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.08);}",
    "#akBookPanel .ak-entry .w{font-weight:600;}",
    "#akBookPanel .ak-entry .t{color:#9fd6a5;flex:1;}",
    "#akBookPanel .ak-entry .x{color:#e8a08a;cursor:pointer;padding:0 6px;}",
    "#akBookPanel .ak-empty{color:#999;padding:8px 0;}",
    /* режим «свой текст» */
    "#akCustomWrap{position:fixed;z-index:99998;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,.7);display:none;}",
    "#akCustomBox{position:absolute;top:5%;left:50%;transform:translateX(-50%);width:min(92vw,640px);",
      "max-height:90vh;display:flex;flex-direction:column;background:#1c1e24;color:#eee;",
      "border-radius:12px;padding:16px;gap:10px;}",
    "#akCustomBox textarea{flex:0 0 40vh;background:#111;color:#eee;border:1px solid #444;border-radius:8px;padding:10px;resize:vertical;}",
    "#akCustomBox .row{display:flex;gap:8px;justify-content:flex-end;}",
    "#akCustomBox button{background:#2f6f4f;color:#fff;border:0;border-radius:8px;padding:8px 14px;cursor:pointer;}",
    "#akReadCustom{position:fixed;z-index:99997;top:0;left:0;right:0;bottom:0;overflow:auto;display:none;",
      "background:#f5f5f0;color:#222;padding:20px 8%;}",
    "#akReadCustom .close{position:sticky;top:0;float:right;font-size:22px;cursor:pointer;color:#888;}",
    "#akReadCustom .body{white-space:pre-wrap;font-size:17px;line-height:1.6;}"
  ].join("");
  var styleEl = document.createElement("style");
  styleEl.textContent = css;
  document.head.appendChild(styleEl);

  /* --------------------------------------------------------------- утилиты */
  function loadMap(key) {
    try { return JSON.parse(localStorage.getItem(key)) || {}; }
    catch (e) { return {}; }
  }
  function saveMap(key, obj) {
    try { localStorage.setItem(key, JSON.stringify(obj)); } catch (e) {}
  }
  var cache = loadMap(CACHE_KEY);
  var book = loadMap(BOOK_KEY);

  function fetchTimeout(url, ms) {
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, ms) : null;
    return fetch(url, ctrl ? { signal: ctrl.signal } : undefined)
      .then(function (r) {
        if (timer) clearTimeout(timer);
        return r;
      })
      .catch(function (e) {
        if (timer) clearTimeout(timer);
        throw e;
      });
  }

  /* ------------------------------------------------------ бэкенды перевода */
  /* офлайн-словарь: chunks по первой букве */
  var dictMem = {};
  var dictLoading = {};
  function loadDictChunk(letter) {
    if (dictMem[letter] !== undefined) return Promise.resolve(dictMem[letter]);
    if (dictLoading[letter]) return dictLoading[letter];
    dictLoading[letter] = fetchTimeout(DICT_PREFIX + letter + ".json", 15000)
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        dictMem[letter] = j || null;
        delete dictLoading[letter];
        return dictMem[letter];
      })
      .catch(function () {
        dictMem[letter] = null;
        delete dictLoading[letter];
        return null;
      });
    return dictLoading[letter];
  }
  function dictForms(w) {
    var forms = [w];
    if (w.slice(-3) === "ies") forms.push(w.slice(0, -3) + "y");
    if (w.slice(-3) === "ves") forms.push(w.slice(0, -3) + "f");
    if (w.slice(-2) === "es") forms.push(w.slice(0, -2));
    if (w.slice(-1) === "s" && w.slice(-2) !== "ss") forms.push(w.slice(0, -1));
    if (w.slice(-3) === "ied") forms.push(w.slice(0, -3) + "y");
    if (w.slice(-2) === "ed") {
      forms.push(w.slice(0, -2));
      if (w.length > 4 && w.charAt(w.length - 3) === w.charAt(w.length - 4)) forms.push(w.slice(0, -3));
    }
    if (w.slice(-3) === "ing") {
      forms.push(w.slice(0, -3));
      forms.push(w.slice(0, -3) + "e");
      if (w.length > 5 && w.charAt(w.length - 4) === w.charAt(w.length - 5)) forms.push(w.slice(0, -4));
    }
    return forms;
  }
  function dictLookup(word) {
    var w = word.trim().toLowerCase();
    if (!/^[a-z][a-z'\-]*$/.test(w)) return Promise.resolve(null);
    return loadDictChunk(w.charAt(0)).then(function (chunk) {
      if (!chunk) return null;
      var forms = dictForms(w);
      /* выбираем лучшую статью среди форм: точная форма, но без полноценных
         значений (только фразы типа "retreating chin") уступает базовой форме */
      var best = null, bestScore = -1;
      for (var i = 0; i < forms.length; i++) {
        var e = chunk[forms[i]];
        if (!e || !(e.m || (e.v && e.v.length))) continue;
        var score = e.m ? (/\d+>/.test(e.m) ? 3 : 1) : 0.5;
        if (i === 0) score += 0.5;
        if (score > bestScore) { bestScore = score; best = e; }
      }
      return best;
    });
  }

  /* статья Мюллера: метки в читаемый вид */
  var MARKS = [
    ["_p. p.", "прич. прош."], ["_v.i.", "гл. непер."], ["_v.t.", "гл. пер."],
    ["_a.", "прил."], ["_adv.", "нареч."], ["_n.", "сущ."], ["_v.", "гл."],
    ["_prep.", "предл."], ["_pron.", "мест."], ["_conj.", "союз"], ["_cj.", "союз"],
    ["_interj.", "межд."], ["_num.", "числ."], ["_pl.", "мн."], ["_attr.", "атрибутивно"],
    ["_Syn:", "син."], ["_Ant:", "ант."], ["_obs.", "уст."], ["_comp.", "сравн. ст."]
  ];
  function cleanArticle(s) {
    s = " " + s + " ";
    for (var i = 0; i < MARKS.length; i++) {
      s = s.split(MARKS[i][0]).join(" " + MARKS[i][1] + " ");
    }
    s = s.replace(/(^|\s)_([а-яё]+\.)/g, "$1$2");
    s = s.replace(/\s{2,}/g, " ").trim();
    return s.split(" | ").join("\n");
  }

  /* Google gtx: слова (dt=bd — словарные значения) и фразы (dt=t) */
  function gtxTranslate(text) {
    var url = GTX.replace("{Q}", encodeURIComponent(text));
    return fetchTimeout(url, 7000)
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var out = {};
        if (Array.isArray(j) && Array.isArray(j[0]) && j[0][0] && typeof j[0][0][0] === "string") {
          out.main = j[0][0][0];
        }
        if (Array.isArray(j) && Array.isArray(j[1]) && j[1].length) {
          out.dict = j[1].slice(0, 3).map(function (e) {
            return { pos: e[0], v: (e[1] || []).slice(0, 5) };
          });
        }
        if (!out.main && !out.dict) throw new Error("пустой ответ");
        return out;
      });
  }

  /* MyMemory — последний рубеж */
  function myMemoryTranslate(text) {
    return fetchTimeout(MYMEMORY.replace("{Q}", encodeURIComponent(text.trim())), 8000)
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var tr = j && j.responseData && j.responseData.translatedText;
        if ((j && j.responseStatus !== 200) || !tr) throw new Error("MyMemory недоступен");
        return tr;
      });
  }

  /* ----------------------------------------------------------- элемент подсказки */
  var pop = document.createElement("div");
  pop.id = "akPop";
  document.body.appendChild(pop);
  var popWord, popTrans, popNote, popTag, popAdd, popSrc, popDict, popMore;
  function buildPop() {
    pop.innerHTML =
      '<div class="ak-head"><span class="ak-word"></span>' +
      '<button class="ak-add" type="button">+ в словарик</button></div>' +
      '<div class="ak-trans"></div>' +
      '<button class="ak-more" type="button">ещё…</button>' +
      '<div class="ak-dict"></div>' +
      '<div class="ak-note"></div>' +
      '<div class="ak-tag">термин игры</div>' +
      '<div class="ak-src"></div>';
    popWord = pop.querySelector(".ak-word");
    popTrans = pop.querySelector(".ak-trans");
    popDict = pop.querySelector(".ak-dict");
    popNote = pop.querySelector(".ak-note");
    popTag = pop.querySelector(".ak-tag");
    popAdd = pop.querySelector(".ak-add");
    popSrc = pop.querySelector(".ak-src");
    popMore = pop.querySelector(".ak-more");
    popMore.addEventListener("click", function (e) {
      e.stopPropagation();
      popTrans.textContent = pop.dataset.full || "";
      popMore.style.display = "none";
    });
    popAdd.addEventListener("click", function (e) {
      e.stopPropagation();
      var w = pop.dataset.word || "";
      if (!w || book[w.toLowerCase()]) return;
      book[w.toLowerCase()] = { word: w, tr: pop.dataset.tr || "", ts: Date.now() };
      saveMap(BOOK_KEY, book);
      popAdd.textContent = "в словарике";
      popAdd.classList.add("saved");
      renderBook();
    });
  }
  buildPop();

  function showPop(x, y, word, opts) {
    opts = opts || {};
    pop.dataset.word = word;
    pop.dataset.tr = "";
    popWord.textContent = word;
    popAdd.style.display = opts.noAdd ? "none" : "";
    popAdd.textContent = book[word.toLowerCase()] ? "в словарике" : "+ в словарик";
    popAdd.classList.toggle("saved", !!book[word.toLowerCase()]);
    if (opts.tagText) {
      popTag.style.display = "";
      popTag.textContent = opts.tagText;
      popTag.className = "ak-tag" + (opts.tagClass ? " " + opts.tagClass : "");
    } else {
      popTag.style.display = "none";
    }
    popNote.style.display = opts.note ? "" : "none";
    popNote.textContent = opts.note || "";
    popTrans.classList.remove("ak-err");
    popTrans.textContent = opts.trans || "перевожу…";
    pop.dataset.tr = opts.trans || "";
    var fullTr = opts.full || "";
    pop.dataset.full = fullTr;
    popMore.style.display = fullTr && fullTr !== opts.trans ? "" : "none";
    popDict.style.display = opts.dictHTML ? "" : "none";
    popDict.innerHTML = opts.dictHTML || "";
    popSrc.textContent = opts.src || "";
    pop.style.display = "block";
    var r = pop.getBoundingClientRect();
    var px = Math.min(Math.max(8, x + 12), innerWidth - r.width - 8);
    var py = y + 18;
    if (py + r.height > innerHeight - 8) py = Math.max(8, y - r.height - 14);
    pop.style.left = px + "px";
    pop.style.top = py + "px";
  }
  function hidePop() { pop.style.display = "none"; }

  /* первое значение из статьи словаря */
  function firstSense(s) {
    var t = s.replace(/^_[IVXLC]+\s+/, "").replace(/^\d+\.\s*/, "");
    var pos = "", rest = t;
    var m = t.match(/^(.*?)\s*\d+>\s*/);
    if (m && m[1].trim()) {
      pos = m[1].trim();
      rest = t.slice(m[0].length);
    }
    var semi = rest.indexOf(";");
    var nextMark = rest.search(/\s+\d+>/);
    var synMark = rest.search(/\s+син\.|\s+ант\./);
    var cut = -1;
    if (semi !== -1) cut = semi;
    if (nextMark !== -1 && (cut === -1 || nextMark < cut)) cut = nextMark;
    if (synMark !== -1 && (cut === -1 || synMark < cut)) cut = synMark;
    var sense = cut === -1 ? rest.trim() : rest.slice(0, cut).trim();
    if (!sense) return t.slice(0, 110);
    var out = (pos ? pos + " " : "") + sense;
    out = out.replace(/^(\S+)\s+\d+\.\s+/, "$1 ");
    if (out.length > 110) {
      out = out.slice(0, 110);
      var c = out.lastIndexOf(" ");
      if (c > 40) out = out.slice(0, c);
      out += "…";
    }
    return out;
  }

  /* статья состоит только из примеров-фраз вида «retreating chin - срезанный подбородок»,
     без собственного значения слова */
  function articleIsExamplesOnly(t) {
    if (/\d+>/.test(t)) return false;
    if (/син\.|ант\./.test(t)) return false;
    var parts = t.split(/;\s*/).filter(function (p) { return p.trim(); });
    if (!parts.length) return false;
    return parts.every(function (p) {
      return /[\w\u00C0-\u024F\u0400-\u04FF\u2019'-]+\s-\s/.test(p.trim());
    });
  }

  /* ----------------------------------------------------------- слово из точки */
  function isWordChar(ch) {
    return /[\w\u00C0-\u024F\u2019']/.test(ch);
  }
  function caretRangeAt(x, y) {
    if (document.caretRangeFromPoint) {
      return document.caretRangeFromPoint(x, y);
    }
    if (document.caretPositionFromPoint) {
      var pos = document.caretPositionFromPoint(x, y);
      if (!pos) return null;
      var r = document.createRange();
      r.setStart(pos.offsetNode, pos.offset);
      r.collapse(true);
      return r;
    }
    return null;
  }
  function wordAtPoint(x, y) {
    var r = caretRangeAt(x, y);
    if (!r || !r.startContainer || r.startContainer.nodeType !== Node.TEXT_NODE) return null;
    var node = r.startContainer;
    var text = node.nodeValue || "";
    var off = r.startOffset;
    var s = off, e = off;
    while (s > 0 && isWordChar(text[s - 1])) s--;
    while (e < text.length && isWordChar(text[e])) e++;
    if (s === e) return null;
    var w = text.slice(s, e);
    if (!/[a-zA-Z]/.test(w)) return null;
    return { node: node, s: s, e: e, word: w };
  }
  function phraseRange(startW, endW) {
    try {
      var r = document.createRange();
      var a = startW, b = endW;
      if (a.node !== b.node) {
        var cmp = a.node.compareDocumentPosition(b.node);
        if (cmp & Node.DOCUMENT_POSITION_PRECEDING) { var t = a; a = b; b = t; }
      } else if (a.s > b.s) { var t2 = a; a = b; b = t2; }
      r.setStart(a.node, a.s);
      r.setEnd(b.node, b.e);
      var text = r.toString().trim();
      return text ? { range: r, text: text } : null;
    } catch (e) { return null; }
  }

  /* --------------------------------------------------------- зона читалки */
  function isReaderArea(el) {
    if (!el || !el.closest) return false;
    if (el.closest("#akPop, #akBookPanel, #akCustomWrap, #akCustomBox, #akFab")) return false;
    return !!(el.closest("#storyDisp") || el.closest("#akReadCustom"));
  }
  function isInteractive(el) {
    if (!el || !el.closest) return true;
    return !!el.closest("button, a, input, select, textarea, .decision, .itemBtn, .soundBtn, .ak-ui");
  }

  /* подсветка выделенной фразы */
  var lastMark = null;
  function markRange(range) {
    clearMark();
    if (!range) return;
    try {
      var hl = document.createElement("span");
      hl.className = "ak-phrase";
      range.surroundContents(hl);
      lastMark = hl;
    } catch (e) { /* разные родители — без подсветки */ }
  }
  function clearMark() {
    if (lastMark && lastMark.parentNode) {
      while (lastMark.firstChild) lastMark.parentNode.insertBefore(lastMark.firstChild, lastMark);
      lastMark.parentNode.removeChild(lastMark);
    }
    lastMark = null;
  }

  /* ------------------------------------------------------------ события */
  var downX, downY, downT, longTimer, dragging = false, downOnReader = false, anchorWord = null, lastPointerType = "";

  document.addEventListener("pointerdown", function (e) {
    lastPointerType = e.pointerType || "";
    if (e.target.closest && e.target.closest("#akPop, #akBookPanel, #akCustomWrap, #akCustomBox, #akFab")) return;
    hidePop();
    clearMark();
    downX = e.clientX; downY = e.clientY; downT = Date.now();
    dragging = false;
    downOnReader = isReaderArea(e.target) && !isInteractive(e.target);
    if (longTimer) clearTimeout(longTimer);
    if (!downOnReader) { anchorWord = null; return; }
    longTimer = setTimeout(function () {
      longTimer = null;
      if (!downOnReader) return;
      anchorWord = wordAtPoint(downX, downY);
      dragging = !!anchorWord;
      if (anchorWord) {
        try { navigator.vibrate && navigator.vibrate(10); } catch (err) {}
        try { window.getSelection().removeAllRanges(); } catch (err) {}
      }
    }, LONGTAP_MS);
  }, { passive: true });

  document.addEventListener("pointermove", function (e) {
    if (!downOnReader) return;
    if (!dragging) {
      /* палец уже уехал — лонгтап не должен срабатывать */
      if (longTimer && Math.hypot(e.clientX - downX, e.clientY - downY) > MOVE_TOLERANCE) {
        clearTimeout(longTimer);
        longTimer = null;
      }
      return;
    }
    var dx = e.clientX - downX, dy = e.clientY - downY;
    if (Math.hypot(dx, dy) < MOVE_TOLERANCE) return;
    var endW = wordAtPoint(e.clientX, e.clientY);
    if (!endW) return;
    var ph = phraseRange(anchorWord, endW);
    if (ph) {
      markRange(ph.range);
      showPop(e.clientX, e.clientY, ph.text, { noAdd: true });
      popTrans.textContent = "перевожу…";
    }
  }, { passive: true });

  document.addEventListener("pointerup", function (e) {
    var wasLong = !longTimer; /* таймер сработал → лонгтап */
    if (longTimer) { clearTimeout(longTimer); longTimer = null; }
    if (!downOnReader) return;
    var moved = Math.hypot(e.clientX - downX, e.clientY - downY) > MOVE_TOLERANCE;

    /* мышь: перевод готового выделения */
    if (e.pointerType === "mouse") {
      var sel = window.getSelection();
      var anchor = sel && sel.anchorNode;
      var host = anchor && anchor.nodeType === Node.TEXT_NODE ? anchor.parentElement : anchor;
      if (sel && !sel.isCollapsed && isReaderArea(host)) {
        var text = sel.toString().trim();
        if (text && /[a-zA-Z]/.test(text)) {
          var rect = sel.getRangeAt(0).getBoundingClientRect();
          translateAndShow(text, rect.left + rect.width / 2, rect.bottom);
        }
        return;
      }
      if (moved || wasLong) return;
      var w = wordAtPoint(e.clientX, e.clientY);
      if (w) {
        markRangeFromWord(w);
        translateAndShow(w.word, e.clientX, e.clientY);
      }
      return;
    }

    /* тач */
    if (dragging) {
      dragging = false;
      var phrase = lastMark ? lastMark.textContent.trim() : null;
      if (!phrase || !/[a-zA-Z]/.test(phrase)) {
        var aw = anchorWord;
        if (aw) {
          markRangeFromWord(aw);
          translateAndShow(aw.word, e.clientX, e.clientY);
        }
        return;
      }
      translateAndShow(phrase, e.clientX, e.clientY);
      return;
    }
    if (moved || wasLong) return;
    var w2 = wordAtPoint(e.clientX, e.clientY);
    if (w2) {
      markRangeFromWord(w2);
      translateAndShow(w2.word, e.clientX, e.clientY);
    }
  }, { passive: true });

  function markRangeFromWord(w) {
    try {
      var r = document.createRange();
      r.setStart(w.node, w.s);
      r.setEnd(w.node, w.e);
      markRange(r);
    } catch (e) {}
  }

  /* ------------------------------------------------- цепочка перевода и показ */
  function isSingleWord(text) {
    return /^[A-Za-z][A-Za-z'\-]*$/.test(text.trim());
  }

  function translateAndShow(text, x, y) {
    var key = text.trim().toLowerCase();

    glossaryEntry(text).then(function (gloss) {
      if (gloss) {
        showPop(x, y, text, {
          trans: gloss.ru,
          note: gloss.note,
          tagText: gloss.tag || "термин игры",
          tagClass: gloss.tag === "персонаж" ? "person" : (gloss.tag === "место" ? "place" : ""),
          src: "термин игры"
        });
        return;
      }

      /* кэш сетевых переводов */
      if (cache[key]) {
        showPop(x, y, text, { trans: cache[key].t, full: cache[key].f || "", src: cache[key].src });
        return;
      }

      showPop(x, y, text, {});

      function finish(tr, src, full) {
        cache[key] = { t: tr, f: full || "", src: src };
        saveMap(CACHE_KEY, cache);
        showPop(x, y, text, { trans: tr, full: full || "", src: src });
      }
      function netFail(msg) {
        showPop(x, y, text, { trans: msg });
        popTrans.classList.add("ak-err");
      }

      if (isSingleWord(text)) {
        dictLookup(text).then(function (entry) {
          var full = null;
          if (entry) {
            full = entry.m ? cleanArticle(entry.m) : entry.v.slice(0, 6).join(", ");
            var plain = !entry.m || !articleIsExamplesOnly(full);
            if (plain) {
              var short = entry.m ? firstSense(full) : full;
              cache[key] = { t: short, f: full, src: "словарь" };
              saveMap(CACHE_KEY, cache);
              showPop(x, y, text, { trans: short, full: full, src: "офлайн-словарь" });
              return;
            }
            /* в словаре только примеры-фразы: основной перевод берём из сети,
               словарную статью оставляем под «ещё…» */
          }
          gtxTranslate(text).then(function (g) {
            if (g.dict && g.dict.length) {
              var html = g.dict.map(function (d) {
                return '<div class="ak-pos"><b>' + d.pos + ":</b> " + d.v.join(", ") + "</div>";
              }).join("");
              var tr = g.main || g.dict.map(function (d) { return d.v[0]; }).join(", ");
              cache[key] = { t: tr, f: full || "", src: "Google" };
              saveMap(CACHE_KEY, cache);
              showPop(x, y, text, { trans: tr, full: full || "", src: "Google", dictHTML: html });
            } else {
              finish(g.main, "Google", full || "");
            }
          }).catch(function () {
            myMemoryTranslate(text).then(function (tr) { finish(tr, "MyMemory", full || ""); })
              .catch(function () { netFail("Не удалось получить перевод (сеть)"); });
          });
        }).catch(function () {
          myMemoryTranslate(text).then(function (tr) { finish(tr, "MyMemory"); })
            .catch(function () { netFail("Не удалось получить перевод (сеть)"); });
        });
        return;
      }

      /* фраза: Google -> MyMemory */
      gtxTranslate(text).then(function (g) {
        if (g.main) finish(g.main, "Google");
        else throw new Error("empty");
      }).catch(function () {
        myMemoryTranslate(text).then(function (tr) { finish(tr, "MyMemory"); })
          .catch(function () { netFail("Не удалось получить перевод (сеть)"); });
      });
    });
  }

  /* во время растягивания фразы запрещаем прокрутку, чтобы жест не обрывался */
  document.addEventListener("touchmove", function (e) {
    if (dragging) e.preventDefault();
  }, { passive: false });

  /* не даём браузеру начать выделение во время жеста: нативное выделение
     вызывает pointercancel, который обрывает растягивание фразы */
  document.addEventListener("selectstart", function (e) {
    if (dragging) { e.preventDefault(); return; }
    if (lastPointerType === "touch" && downOnReader && !isInteractive(e.target)) e.preventDefault();
  }, { passive: false });

  /* подавляем контекстное меню только на тексте читалки */
  document.addEventListener("contextmenu", function (e) {
    if (isReaderArea(e.target) && !isInteractive(e.target)) e.preventDefault();
  });

  addEventListener("scroll", hidePop, true);
  addEventListener("resize", hidePop);

  /* восстановление после сворачивания приложения: браузер замораживает вкладку,
     часть событий может потеряться — сбрасываем состояние касания, чтобы оно не «застряло» */
  function resetTouchState() {
    if (longTimer) { clearTimeout(longTimer); longTimer = null; }
    dragging = false;
    downOnReader = false;
    anchorWord = null;
    hidePop();
    clearMark();
  }
  document.addEventListener("pointercancel", resetTouchState);
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") resetTouchState();
  });

  /* ------------------------------------------------------------- словарик */
  var fab = document.createElement("div");
  fab.id = "akFab";
  fab.innerHTML =
    '<button type="button" data-act="book">Словарик</button>' +
    '<button type="button" data-act="custom">Свой текст</button>';
  document.body.appendChild(fab);

  var panel = document.createElement("div");
  panel.id = "akBookPanel";
  document.body.appendChild(panel);
  function renderBook() {
    var keys = Object.keys(book).sort();
    var html = "<h3>Мой словарик (" + keys.length + ")</h3>";
    if (!keys.length) html += '<div class="ak-empty">Пусто. Нажмите «+ в словарик» на подсказке.</div>';
    html += keys.map(function (k) {
      var it = book[k];
      return '<div class="ak-entry" data-k="' + k.replace(/"/g, "&quot;") + '">' +
        '<span class="w">' + it.word + "</span><span class=\"t\">" + (it.tr || "—") + "</span>" +
        '<span class="x" title="удалить">×</span></div>';
    }).join("");
    panel.innerHTML = html;
  }
  renderBook();

  fab.addEventListener("click", function (e) {
    var act = e.target.getAttribute && e.target.getAttribute("data-act");
    if (act === "book") {
      panel.style.display = panel.style.display === "block" ? "none" : "block";
    } else if (act === "custom") {
      customWrap.style.display = customWrap.style.display === "flex" ? "none" : "flex";
    }
  });
  panel.addEventListener("click", function (e) {
    if (!e.target.classList.contains("x")) return;
    var entry = e.target.closest(".ak-entry");
    if (entry) {
      delete book[entry.getAttribute("data-k")];
      saveMap(BOOK_KEY, book);
      renderBook();
    }
  });

  /* --------------------------------------------------------- режим «свой текст» */
  var customWrap = document.createElement("div");
  customWrap.id = "akCustomWrap";
  customWrap.innerHTML =
    '<div id="akCustomBox">' +
    '<h3 style="margin:0">Свой текст</h3>' +
    '<textarea placeholder="Вставьте текст истории или любую английскую фразу…" spellcheck="false"></textarea>' +
    '<div class="row"><button type="button" data-a="cancel" style="background:#555">Отмена</button>' +
    '<button type="button" data-a="read">Читать</button></div></div>';
  document.body.appendChild(customWrap);

  var reader = document.createElement("div");
  reader.id = "akReadCustom";
  reader.innerHTML = '<span class="close" title="закрыть">×</span><div class="body"></div>';
  document.body.appendChild(reader);

  customWrap.addEventListener("click", function (e) {
    var a = e.target.getAttribute && e.target.getAttribute("data-a");
    if (a === "cancel") customWrap.style.display = "none";
    if (a === "read") {
      var t = customWrap.querySelector("textarea").value || "";
      reader.querySelector(".body").textContent = t;
      reader.style.display = "block";
      customWrap.style.display = "none";
    }
  });
  reader.addEventListener("click", function (e) {
    if (e.target.classList.contains("close")) reader.style.display = "none";
  });
})();
