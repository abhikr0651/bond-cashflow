/* The page that a client link opens. It shows one quotation and nothing else. Nothing is shown until the link has been checked against the bond files. */
(function () {
  'use strict';
  var V = window.BondView, E = window.BondEngine, $ = function (id) { return document.getElementById(id); }, now = null, ASK = ' Please ask your relationship manager for a new one.';
  function no(t) { now = null; document.body.classList.add('noshare'); $('card').hidden = $('result').hidden = true; $('prompt').hidden = false; $('prompt').textContent = t; }
  async function open() {
    var h = location.hash, p, data, x; if (!/^#q=./.test(h)) return no('Open the full link that your relationship manager sent you.');
    try { p = await V.decode(h.slice(3).replace(/(?:%[0-9a-f]{2}|[^\w-])+$/i, '')); } catch (e) { return no(e.old ? 'This browser is too old to open the quotation. Please update your phone or browser, or ask your relationship manager for the PDF.' : e.oldLink ? 'This link was made with an older version of this page.' + ASK : 'This link is incomplete or has been changed.' + ASK); }
    data = await V.loadAll(['desk-terms', 'bonds', 'payouts', 'holidays', 'nsdl', 'defaults', 'locked']); if (['desk-terms', 'bonds', 'nsdl', 'defaults', 'holidays', 'locked'].some(function (n) { return data[n].missing; })) return no('This quotation could not be checked just now. Please open the link again in a few minutes.');
    var z = V.linkProblem(p, data, V.today()); if (z) return no(z.gone ? 'This quotation is no longer available. Please speak to your relationship manager.' : 'This quotation could not be confirmed from the bond files.' + ASK);
    try { x = V.fromLink(p, data); } catch (e) { return no('This link is incomplete or has been changed.' + ASK); }
    $('prompt').hidden = true; $('card').hidden = $('result').hidden = false; V.drawCard(x.q, x.q.terms, x.m); V.drawQuote(x.q, x.m, false);
    var late = x.q.settle < V.today(); $('expired').hidden = !late; if (late) { $('expired').textContent = 'This quotation has expired: its settlement date was ' + E.fmt(x.q.settle) + '. Ask your relationship manager for a new price.'; return; }
    now = x; document.body.classList.remove('noshare'); ['xls', 'copy', 'wa', 'pdf'].forEach(function (b) { $(b).disabled = false; });
  }
  $('disc').textContent = V.C.disclaimer; V.buttons(function () { return now; }); addEventListener('hashchange', function () { location.reload(); });
  window.bondOpen = open().catch(function (e) { console.error(e); no('This quotation could not be opened.' + ASK); });
  window.bondReady = true; // quote.html shows a message if this line is never reached
})();
