/* ============================================================
   《觉醒年代》项目展示站 · 交互脚本
   原生 JS：DOM 查询 / 事件委托 / classList / IntersectionObserver
            localStorage 持久化 / Canvas 2D 绘图
   ============================================================ */
(function () {
  "use strict";

  /* ---------- 1. 移动端导航展开 ---------- */
  var toggle = document.querySelector(".nav-toggle");
  var links = document.querySelector(".nav-links");

  if (toggle && links) {
    toggle.addEventListener("click", function () {
      var open = links.classList.toggle("open");
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
    });

    links.addEventListener("click", function (e) {
      if (e.target.tagName === "A") {
        links.classList.remove("open");
        toggle.setAttribute("aria-expanded", "false");
      }
    });
  }

  /* ---------- 2. 滚动进场：IntersectionObserver ---------- */
  var revealItems = document.querySelectorAll(".reveal");

  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("in");
            io.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -12% 0px", threshold: 0.12 }
    );
    revealItems.forEach(function (el) {
      io.observe(el);
    });
  } else {
    revealItems.forEach(function (el) {
      el.classList.add("in");
    });
  }

  /* ---------- 3. 返回顶部 ---------- */
  var toTop = document.querySelector(".to-top");

  if (toTop) {
    toTop.addEventListener("click", function () {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    window.addEventListener(
      "scroll",
      function () {
        toTop.classList.toggle("show", window.scrollY > 520);
      },
      { passive: true }
    );
  }

  /* ---------- 4. 五幕详情：手风琴 + 进度持久化 ---------- */
  var ACTS = [
    {
      id: "act1",
      no: "第一幕",
      name: "鸦片战争",
      year: "1840",
      dynasty: 70,
      goal: "在虎门海滩与珠江口之间，看清“船坚炮利”四个字背后的落差。",
      text:
        "玩家以清军水勇的身份参与虎门销烟与沿岸防守，从搬运烟箱、修筑炮台到迎击登陆的英军。这一关打的是“知道自己打不过，还是要打”。关卡结束后国运从 100 落到 70。",
      tags: ["虎门海滩", "珠江口炮台", "海上遭遇"]
    },
    {
      id: "act2",
      no: "第二幕",
      name: "太平天国运动",
      year: "1851",
      dynasty: 55,
      goal: "用一套资源分配系统，体会一场农民战争如何从“均田”走到“天京事变”。",
      text:
        "这一关加入了经营层：每月分配粮草、兵员与民心，三项资源互相牵制。分配失衡会直接压低战场上的初始兵力。金田起义、天京内讧、天京陷落三个事件把十四年压缩成三个决策点。",
      tags: ["金田起义", "资源分配", "天京事变"]
    },
    {
      id: "act3",
      no: "第三幕",
      name: "洋务运动",
      year: "1861",
      dynasty: 35,
      goal: "在江南制造总局造炮，在黄海海面上把这些炮打出去。",
      text:
        "前半段在制造总局的车间里推进生产线，后半段是整章唯一的纯海战关卡：可走区只有定远舰甲板，四周是海，松岛舰钉在右舷外持续齐射。甲午一战把三十年洋务的账一次结清。",
      tags: ["江南制造总局", "黄海海战", "定远舰甲板"]
    },
    {
      id: "act4",
      no: "第四幕",
      name: "戊戌变法",
      year: "1898",
      dynasty: 25,
      goal: "在南海会馆里做一百零三天的选择，然后看它怎么被一夜推翻。",
      text:
        "公车上书、戊戌变法、戊戌政变、六君子就义四个事件串成一条窄路。玩家做出的每一个选择都会减少可用时间，最后在菜市口收束。这一幕的节奏刻意做得比前三幕快。",
      tags: ["南海会馆", "公车上书", "戊戌政变"]
    },
    {
      id: "act5",
      no: "第五幕",
      name: "辛亥革命",
      year: "1911",
      dynasty: 0,
      goal: "从武昌城头的一声枪响，走到一纸退位诏书。",
      text:
        "总督衙门、武昌起义、南京临时政府、清帝退位，四件事把两千一百三十二年的君主专制收进一张卡片。国运在这里归零，全篇终。",
      tags: ["武昌起义", "总督衙门", "清帝退位"]
    }
  ];

  var actButtons = document.querySelectorAll(".act");
  var detail = document.querySelector(".act-detail");
  var STORE_KEY = "jxnnd_read_acts";

  function readStore() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (err) {
      return [];
    }
  }

  function writeStore(list) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(list));
    } catch (err) {
      /* 隐私模式下 localStorage 不可写，忽略即可 */
    }
  }

  function paintActProgress() {
    var read = readStore();
    actButtons.forEach(function (btn) {
      var id = btn.dataset.act;
      btn.classList.toggle("is-read", read.indexOf(id) > -1);
    });

    var filled = document.querySelector("#actProgress");
    var count = document.querySelector("#actCount");

    if (filled) {
      filled.style.width = (read.length / ACTS.length) * 100 + "%";
    }
    if (count) {
      count.textContent = read.length + " / " + ACTS.length + " 幕";
    }
  }

  function openAct(id, scroll) {
    var act = ACTS.filter(function (item) {
      return item.id === id;
    })[0];
    if (!act || !detail) return;

    actButtons.forEach(function (btn) {
      btn.setAttribute("aria-expanded", btn.dataset.act === id ? "true" : "false");
    });

    detail.innerHTML =
      '<h4>' +
      act.no +
      " · " +
      act.name +
      "（" +
      act.year +
      "）</h4><p>" +
      act.text +
      '</p><div class="meta"><span>国运收在 <b>' +
      act.dynasty +
      "</b></span><span>目标：<b>" +
      act.goal +
      "</b></span><span>场景：<b>" +
      act.tags.join(" / ") +
      "</b></span></div>";
    detail.classList.add("open");

    if (scroll) {
      detail.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }

    var read = readStore();
    if (read.indexOf(id) === -1) {
      read.push(id);
      writeStore(read);
      paintActProgress();
    }
  }

  if (actButtons.length) {
    actButtons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        openAct(btn.dataset.act, false);
      });
    });

    openAct("act1", false);

    var reset = document.querySelector("#resetActs");
    if (reset) {
      reset.addEventListener("click", function () {
        writeStore([]);
        paintActProgress();
      });
    }

    paintActProgress();
  }

  /* ---------- 5. Canvas：国运曲线（像素风折线图） ---------- */
  var canvas = document.querySelector("#fateChart");

  if (canvas && canvas.getContext) {
    var ctx = canvas.getContext("2d");
    var W = canvas.width;
    var H = canvas.height;
    var PAD = { left: 62, right: 58, top: 36, bottom: 52 };

    var POINTS = [
      { label: "1840", name: "鸦片战争", value: 70 },
      { label: "1851", name: "太平天国", value: 55 },
      { label: "1861", name: "洋务运动", value: 35 },
      { label: "1898", name: "戊戌变法", value: 25 },
      { label: "1911", name: "辛亥革命", value: 0 }
    ];

    function px(i) {
      var innerW = W - PAD.left - PAD.right;
      return PAD.left + (innerW / (POINTS.length - 1)) * i;
    }

    function py(v) {
      var innerH = H - PAD.top - PAD.bottom;
      return PAD.top + innerH * (1 - v / 100);
    }

    function drawChart() {
      ctx.clearRect(0, 0, W, H);

      /* 网格 */
      ctx.strokeStyle = "rgba(236,227,207,0.12)";
      ctx.lineWidth = 1;
      ctx.font = "14px 'PingFang SC', 'Microsoft YaHei', sans-serif";
      ctx.fillStyle = "rgba(168,158,138,0.9)";

      [0, 25, 50, 75, 100].forEach(function (v) {
        var y = Math.round(py(v)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(PAD.left, y);
        ctx.lineTo(W - PAD.right, y);
        ctx.stroke();
        ctx.fillText(String(v), 22, y + 4);
      });

      /* 折线 */
      ctx.strokeStyle = "#d9a94a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      POINTS.forEach(function (p, i) {
        var x = px(i);
        var y = py(p.value);
        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      });
      ctx.stroke();

      /* 节点与文字 */
      POINTS.forEach(function (p, i) {
        var x = px(i);
        var y = py(p.value);

        ctx.fillStyle = "#0a0d14";
        ctx.fillRect(Math.round(x) - 5, Math.round(y) - 5, 10, 10);
        ctx.strokeStyle = "#8f2f2f";
        ctx.lineWidth = 2;
        ctx.strokeRect(Math.round(x) - 5, Math.round(y) - 5, 10, 10);

        ctx.fillStyle = "#ece3cf";
        ctx.font = "16px 'PingFang SC', 'Microsoft YaHei', sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(String(p.value), x, y - 12);
        ctx.fillStyle = "rgba(168,158,138,0.95)";
        ctx.fillText(p.label, x, H - 24);
        ctx.fillStyle = "rgba(236,227,207,0.75)";
        ctx.fillText(p.name, x, H - 8);
        ctx.textAlign = "start";
      });
    }

    /* 按容器实际宽度和设备像素比重绘，避免被 CSS 缩放后发虚 */
    var lastW = 0;

    function fit() {
      var w = canvas.clientWidth;
      if (!w || w === lastW) return;
      lastW = w;
      var ratio = Math.min(window.devicePixelRatio || 1, 2);
      var h = Math.round((w * 380) / 960);
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      canvas.style.height = h + "px";
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      W = w;
      H = h;
      drawChart();
    }

    fit();
    window.addEventListener("resize", fit, { passive: true });
  }

  /* ---------- 6. 年度数字滚动（首页统计条） ---------- */
  var counters = document.querySelectorAll("[data-count]");

  if (counters.length && "IntersectionObserver" in window) {
    var co = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          var el = entry.target;
          var target = Number(el.dataset.count);
          var start = performance.now();
          var dur = 900;

          function step(now) {
            var t = Math.min((now - start) / dur, 1);
            el.textContent = Math.round(target * (1 - Math.pow(1 - t, 3)));
            if (t < 1) requestAnimationFrame(step);
          }

          requestAnimationFrame(step);
          co.unobserve(el);
        });
      },
      { threshold: 0.6 }
    );

    counters.forEach(function (el) {
      co.observe(el);
    });
  }
})();