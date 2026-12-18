(function () {
  'use strict';
  var canvas = document.getElementById('flight');
  var ctx = canvas.getContext('2d');
  var launch = document.getElementById('start');
  var pause = document.getElementById('pause');
  var status = document.getElementById('status');
  if (!ctx) { launch.disabled = true; status.textContent = 'Canvas 2D is unavailable.'; return; }
  var names = ['Orion', 'Ursa Major', 'Cassiopeia', 'Andromeda', 'Pegasus', 'Cygnus', 'Scorpius', 'Leo'];
  var keys = {};
  var pulses = {};
  var stars = [];
  for (var i = 0; i < 115; i++) stars.push([Math.random() * 840, Math.random() * 435]);
  var x = 420, y = 218, depth = 0, score = 0, gate = 0, elapsed = 0;
  var active = false, paused = false, last = Date.now(), lastStatus = '', crossHeld = false, optionsHeld = false;
  function start() {
    x = 420; y = 218; depth = 0; score = 0; gate = 0; elapsed = 0;
    active = true; paused = false; last = Date.now();
    launch.textContent = 'Restart'; pause.textContent = 'Pause'; pause.disabled = false;
  }
  function togglePause() {
    if (!active) return;
    paused = !paused; last = Date.now(); pause.textContent = paused ? 'Resume' : 'Pause';
  }
  launch.onclick = start;
  pause.onclick = togglePause;
  var buttons = document.querySelectorAll('[data-key]');
  for (var j = 0; j < buttons.length; j++) {
    buttons[j].onclick = function () { pulses[this.getAttribute('data-key')] = Date.now() + 360; };
  }
  function pressed(code, now) { return keys[code] || (pulses[code] || 0) > now; }
  window.addEventListener('keydown', function (event) {
    var key = event.keyCode;
    if (key === 27 && !event.repeat) togglePause();
    if (event.target.tagName === 'BUTTON' && key === 32) return;
    if ((key >= 37 && key <= 40) || key === 32 || key === 83) {
      keys[key] = true; event.preventDefault();
    }
  });
  window.addEventListener('keyup', function (event) { delete keys[event.keyCode]; });
  window.addEventListener('blur', function () { keys = {}; if (active && !paused) togglePause(); });
  document.addEventListener('visibilitychange', function () { if (document.hidden && active && !paused) togglePause(); });
  function readPad() {
    try {
      var getPads = navigator.getGamepads || navigator.webkitGetGamepads;
      var pads = getPads ? getPads.call(navigator) : [];
      for (var index = 0; pads && index < pads.length; index++) {
        if (pads[index] && pads[index].connected !== false) return pads[index];
      }
    } catch (error) { /* Keyboard and pointer remain available. */ }
    return null;
  }
  function down(pad, index) {
    var button = pad && pad.buttons && pad.buttons[index];
    return typeof button === 'number' ? button > 0.35 : !!(button && (button.pressed || button.value > 0.35));
  }
  function axis(pad, index) {
    var value = pad && pad.axes ? pad.axes[index] : 0;
    return Math.abs(value) > 0.16 ? Math.max(-1, Math.min(1, value)) : 0;
  }
  function frame() {
    var now = Date.now(), dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    var pad = readPad(), cross = down(pad, 0), options = down(pad, 9);
    if (cross && !crossHeld) { if (!active) start(); else if (paused) togglePause(); }
    if (options && !optionsHeld) togglePause();
    crossHeld = cross; optionsHeld = options;
    var targetX = 420 + 130 * Math.sin(gate * 2.23);
    var targetY = 218 + 73 * Math.sin(gate * 1.67);
    if (active && !paused) {
      elapsed = Math.min(90, elapsed + dt);
      var horizontal = (pressed(39, now) || down(pad, 15) ? 1 : 0) - (pressed(37, now) || down(pad, 14) ? 1 : 0);
      var vertical = (pressed(40, now) || down(pad, 13) ? 1 : 0) - (pressed(38, now) || down(pad, 12) ? 1 : 0);
      x = Math.max(22, Math.min(818, x + (horizontal || axis(pad, 0)) * 225 * dt));
      y = Math.max(22, Math.min(413, y + (vertical || axis(pad, 1)) * 225 * dt));
      depth += (pressed(32, now) || pressed(83, now) || down(pad, 6) ? 0.09 : 0.32) * dt;
      if (depth >= 1) {
        if (Math.pow(x - targetX, 2) + Math.pow(y - targetY, 2) < 73 * 73) score++;
        gate++;
        depth = 0;
      }
      if (elapsed >= 90) { active = false; launch.textContent = 'Play again'; pause.disabled = true; }
    }
    ctx.fillStyle = '#081428'; ctx.fillRect(0, 0, 840, 435);
    ctx.fillStyle = '#bddeee';
    for (var star = 0; star < stars.length; star++) ctx.fillRect(stars[star][0], stars[star][1], 1.4, 1.4);
    var planet = ctx.createRadialGradient(359, 477, 10, 420, 588, 251);
    planet.addColorStop(0, '#5d99bf'); planet.addColorStop(0.86, '#1c4973'); planet.addColorStop(1, '#72c6f1');
    ctx.fillStyle = planet; ctx.beginPath(); ctx.arc(420, 588, 251, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#87e8ff'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(targetX, targetY, 16 + depth * 67, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#caefff'; ctx.font = 'bold 16px Arial'; ctx.textAlign = 'center';
    ctx.fillText(names[gate % names.length].toUpperCase(), targetX, targetY - 24 - depth * 66);
    ctx.fillStyle = '#ffdc9b'; ctx.beginPath();
    ctx.moveTo(x, y - 12); ctx.lineTo(x + 12, y + 10); ctx.lineTo(x, y + 5); ctx.lineTo(x - 12, y + 10); ctx.closePath(); ctx.fill();
    var message = elapsed >= 90 ? 'Flight complete · ' + score + ' checkpoints' : active
      ? (paused ? 'Paused · ' : '') + Math.ceil(90 - elapsed) + ' seconds · ' + score + ' checkpoints' : 'Ready for launch';
    if (message !== lastStatus) { status.textContent = message; lastStatus = message; }
    if (window.requestAnimationFrame) window.requestAnimationFrame(frame);
    else window.setTimeout(frame, 33);
  }
  frame();
}());
