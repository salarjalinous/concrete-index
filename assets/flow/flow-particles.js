/* The Concrete Index · money-flow particles (PRD 7.2, 12.3). One canvas over
 * the static drawing draws only the dots: a fine point with a thin streak
 * fading out behind it. Every dot moves left to right at one constant speed in
 * CSS px per second (speed encodes nothing) and wraps inside its own lane: the
 * point re-enters on the left as its streak runs out on the right, so the
 * number of dots in a lane never changes. The streak is drawn once to a sprite;
 * the frame loop allocates nothing.
 *
 *   var p = CIFlowParticles.create(canvas, { speed, color })
 *   p.setLanes([{ x, y, w, h, n, fx, dy }])   geometry in CSS px
 *   p.step(dtSeconds); p.draw()
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CIFlowParticles = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var MAX = 256;             // above the 240 desktop cap
  var TAIL = 36, HEAD = 1;   // streak length and point radius, CSS px
  var PAD = 2;               // sprite margin around the point

  function create(canvas, opts) {
    opts = opts || {};
    var ctx = canvas.getContext('2d', { alpha: true });
    var xs = new Float32Array(MAX), lanes = [], count = 0, dpr = 1, cw = 0, ch = 0;
    var speed = opts.speed || 96, color = opts.color || '#f7f3ef';
    var sprite = document.createElement('canvas');
    var SW = TAIL + HEAD + PAD, SH = 2 * (HEAD + PAD);

    function paintSprite() {
      sprite.width = Math.round(SW * dpr); sprite.height = Math.round(SH * dpr);
      var s = sprite.getContext('2d'), mid = SH / 2;
      s.setTransform(dpr, 0, 0, dpr, 0, 0);
      // the streak: a 1px line, solid at the point and gone at the tail
      s.fillStyle = color;
      s.fillRect(0, mid - 0.5, TAIL, 1);
      var g = s.createLinearGradient(0, 0, TAIL, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, 'rgba(0,0,0,0.16)'); g.addColorStop(1, 'rgba(0,0,0,0.7)');
      s.globalCompositeOperation = 'destination-in';
      s.fillStyle = g; s.fillRect(0, 0, SW, SH);
      s.globalCompositeOperation = 'source-over';
      s.fillStyle = color;
      s.beginPath(); s.arc(TAIL, mid, HEAD, 0, 6.2832); s.fill();
    }

    function size(w, h) {
      dpr = Math.min(window.devicePixelRatio || 1, 2);   // backing store capped at 2x
      cw = w; ch = h;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      canvas.style.setProperty('width', w + 'px');
      canvas.style.setProperty('height', h + 'px');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      paintSprite();
    }

    function setLanes(ls) {
      lanes = ls; count = 0;
      for (var i = 0; i < ls.length; i++) {
        var L = ls[i];
        L.from = count;
        for (var j = 0; j < L.n && count < MAX; j++) xs[count++] = L.fx[j] * L.w;
        L.to = count;
      }
    }

    function step(dt) {
      var d = speed * dt;
      for (var i = 0; i < lanes.length; i++) {
        var L = lanes[i];
        for (var k = L.from; k < L.to; k++) {
          var x = xs[k] + d;
          xs[k] = x >= L.w ? x - L.w : x;
        }
      }
    }

    function draw() {
      ctx.clearRect(0, 0, cw, ch);
      for (var i = 0; i < lanes.length; i++) {
        var L = lanes[i];
        ctx.save();
        ctx.beginPath(); ctx.rect(L.x, L.y, L.w, L.h); ctx.clip();
        for (var k = L.from; k < L.to; k++) {
          var x = L.x + xs[k] - TAIL, y = L.y + L.dy[k - L.from] - SH / 2;
          ctx.drawImage(sprite, x, y, SW, SH);
          if (xs[k] < TAIL) ctx.drawImage(sprite, x + L.w, y, SW, SH);   // the rest of its streak, leaving on the right
        }
        ctx.restore();
      }
    }

    function drawn() { return count; }
    return { size: size, setLanes: setLanes, step: step, draw: draw, drawn: drawn, speed: speed };
  }

  return { create: create, MAX: MAX };
}));
