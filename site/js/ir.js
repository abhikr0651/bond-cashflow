/* Internal revenue (IR), for RMs only. Loaded by index.html and by nothing else: quote.html, which clients open, must never load this file.
   Nothing here is passed to a client output. */
(function (root, factory) { var api = factory(typeof module === 'object' && module.exports ? require('./engine.js') : root.BondEngine); if (typeof module === 'object' && module.exports) module.exports = api; else root.BondIR = api; })(typeof self !== 'undefined' ? self : this, function (E) {
  'use strict';
  var SHOW = true; // false removes the IR box from the RM page
  // sell: the quotation shown to the client. buy: { mode: 'yield' or 'price', value } at which the RM gets the same bonds, settling on the same day.
  function revenue(terms, deal, sell, buy, holidays) {
    var b = E.quote(terms, Object.assign({}, deal, { qty: sell.qty, mode: buy.mode, value: buy.value }), holidays), ir = E.round(sell.principalAmt - b.principalAmt, 2);
    return { buy: b, ir: ir, per100: E.round(sell.clean - b.clean, 4), perBond: E.round(ir / sell.qty, 2), spread: b.yield - sell.yield, ofFace: ir / sell.faceTotal, ofPaid: ir / sell.consideration };
  }
  return { SHOW: SHOW, revenue: revenue };
});
