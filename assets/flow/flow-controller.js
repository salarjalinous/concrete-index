/* The Concrete Index · money-flow controller (PRD 7.2, 12.3).
 *
 *   var flow = CIFlow.mount(figureEl, { fmt: ci.fmt })
 *   flow.render(model)    lay out for this viewport and update the markup only
 *                         where it differs from what is in the page
 *
 * Wires the agency split toggle and Esc on open definitions. The drawing holds
 * still: nothing here runs a frame loop.
 */
(function (root) {
  'use strict';
  var L = root.CIFlowLayout, S = root.CIFlowSVG;

  function isMobile() { return window.innerWidth < 600; }

  function mount(fig, opts) {
    var fmt = opts.fmt, model = null, lay = null;

    function q(sel) { return fig.querySelector(sel); }

    /* ---------------- markup ---------------- */
    function geometry(m) {
      var mobile = isMobile();
      return L.layout(m.lanes.map(function (l) { return { id: l.id, value: l.missing ? null : l.value }; }),
        { viewportW: window.innerWidth, mobile: mobile });
    }

    function render(m) {
      model = m;
      var next = geometry(m), html = S.figure(m, next, fmt);
      lay = next;
      if (fig.getAttribute('data-sig') !== sig(html)) {
        var active = document.activeElement, keep = active && fig.contains(active) ? selectorOf(active) : null;
        var tableOpen = q('.flow__table') && q('.flow__table').open;
        fig.innerHTML = html;
        fig.setAttribute('data-sig', sig(html));
        if (tableOpen) q('.flow__table').open = true;
        if (keep) { var el = fig.querySelector(keep); if (el) el.focus(); }
      }
      wire();
    }

    var sig = S.sig;
    function selectorOf(el) {
      if (el.id) return '#' + el.id;
      var lane = el.closest('.flow-lane');
      var cls = el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : el.tagName.toLowerCase();
      if (el.tagName === 'SUMMARY') cls = (el.parentElement.className ? '.' + el.parentElement.className.split(' ')[0] : 'details') + ' > summary';
      return lane ? '#' + lane.id + ' ' + cls : cls;
    }

    /* ---------------- controls ---------------- */
    function wire() {
      fig.querySelectorAll('.flow-lane__split').forEach(function (b) { b.hidden = false; });
    }

    fig.addEventListener('click', function (e) {
      var sp = e.target.closest('.flow-lane__split');
      if (sp) {
        var on = sp.getAttribute('aria-pressed') !== 'true';
        sp.setAttribute('aria-pressed', on ? 'true' : 'false');
        showSplit(sp.closest('.flow-lane'), on);
      }
    });

    function showSplit(lane, on) {
      var panel = lane && lane.querySelector('.flow-split');
      if (!panel) return;
      lane.classList.toggle('is-split', on);
      panel.hidden = !on;
    }

    /* Esc closes an open definition (or a pinned split) and returns focus. */
    fig.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      var d = e.target.closest('details.flow-def[open]');
      if (d) { d.open = false; d.querySelector('summary').focus(); e.preventDefault(); return; }
      var lane = e.target.closest('.flow-lane.is-split');
      if (lane) {
        var b = lane.querySelector('.flow-lane__split');
        if (b) b.setAttribute('aria-pressed', 'false');
        showSplit(lane, false);
      }
    });
    /* One definition open at a time. */
    fig.addEventListener('toggle', function (e) {
      if (!e.target.matches || !e.target.matches('details.flow-def') || !e.target.open) return;
      fig.querySelectorAll('details.flow-def[open]').forEach(function (d) { if (d !== e.target) d.open = false; });
    }, true);

    var rt = 0, lastW = window.innerWidth;
    window.addEventListener('resize', function () {
      clearTimeout(rt);
      rt = setTimeout(function () {
        if (window.innerWidth === lastW) return;
        lastW = window.innerWidth;
        if (model) render(model);
      }, 150);
    });

    return { render: render, layout: function () { return lay; } };
  }

  root.CIFlow = { mount: mount };
})(typeof window !== 'undefined' ? window : this);
