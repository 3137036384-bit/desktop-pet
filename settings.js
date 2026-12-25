(() => {
  const listEl = document.getElementById("list");
  const timeEl = document.getElementById("time");
  const msgEl = document.getElementById("msg");
  const flags = ["studyReminder", "hourlyChime", "waterReminder", "quietHours"];
  let times = [];

  function msg(t) {
    msgEl.textContent = t;
    clearTimeout(msg.timer);
    msg.timer = setTimeout(() => { msgEl.textContent = ""; }, 2500);
  }

  function render(s) {
    times = Array.isArray(s.studyTimes) ? s.studyTimes.slice() : [];
    listEl.innerHTML = "";
    if (times.length === 0) {
      const li = document.createElement("li");
      li.className = "empty";
      li.textContent = "还没有学习时间，在下面添加一个吧";
      listEl.appendChild(li);
    }
    for (const t of times) {
      const li = document.createElement("li");
      const span = document.createElement("span");
      span.textContent = "每天 " + t;
      const del = document.createElement("button");
      del.className = "del";
      del.textContent = "删除";
      del.onclick = () => {
        times = times.filter((x) => x !== t);
        window.settingsAPI.saveStudyTimes(times);
        msg("已删除 " + t);
      };
      li.appendChild(span);
      li.appendChild(del);
      listEl.appendChild(li);
    }
    for (const k of flags) document.getElementById(k).checked = Boolean(s[k]);
  }

  document.getElementById("add").onclick = () => {
    const v = timeEl.value;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) { msg("请先选择一个时间"); return; }
    if (times.includes(v)) { msg(v + " 已经有了"); return; }
    if (times.length >= 12) { msg("最多设置 12 个时间"); return; }
    times.push(v);
    times.sort();
    window.settingsAPI.saveStudyTimes(times);
    msg("已添加 " + v);
  };

  for (const k of flags) {
    document.getElementById(k).onchange = (e) => window.settingsAPI.setFlag(k, e.target.checked);
  }
  document.getElementById("close").onclick = () => window.settingsAPI.close();

  window.settingsAPI.onChanged((s) => render(s));
  window.settingsAPI.get().then(render);
})();
