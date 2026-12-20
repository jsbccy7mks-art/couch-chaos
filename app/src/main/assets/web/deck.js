// A "deck" of numbered cards that are dealt in a shuffled order, so nothing comes round again until
// every card has been seen. Only a seed and a position are stored, so remembering is tiny
// (the prompt list has thousands of cards). Used by the TV for the Telephone Doodle prompts.
(function () {
  var CC = (window.CC = window.CC || {});

  function rng(seed) {
    var a = seed | 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // n: how many cards. store: anything with getItem/setItem (localStorage). key: where to remember the place.
  CC.makeDeck = function (n, store, key) {
    var st;
    var order = null;

    function fresh() { return { n: n, seed: (Math.random() * 4294967296) >>> 0, pos: 0 }; }
    function load() {
      try {
        var d = JSON.parse(store.getItem(key) || 'null');
        // A different number of cards (the list changed in an update) means the saved place means nothing.
        if (d && d.n === n && typeof d.seed === 'number' && isFinite(d.seed) && d.pos >= 0 && d.pos <= n && Math.floor(d.pos) === d.pos) return d;
      } catch (e) { /* unreadable: start again */ }
      return fresh();
    }
    function save() { try { store.setItem(key, JSON.stringify(st)); } catch (e) { /* storage full or blocked */ } }
    function shuffled(seed) {
      var a = [];
      var i;
      for (i = 0; i < n; i++) a.push(i);
      var r = rng(seed);
      for (i = n - 1; i > 0; i--) {
        var j = Math.floor(r() * (i + 1));
        var t = a[i];
        a[i] = a[j];
        a[j] = t;
      }
      return a;
    }

    st = load();

    return {
      // The next card's number. skip(i) can say "not this one, it is already in use": that card is passed over
      // (and counts as used for this round of the deck).
      next: function (skip) {
        var tries = 0;
        for (;;) {
          if (st.pos >= n) { st = fresh(); order = null; }
          if (!order) order = shuffled(st.seed);
          var i = order[st.pos++];
          tries++;
          if (skip && skip(i) && tries < 12) continue;
          save();
          return i;
        }
      },
      state: function () { return { n: st.n, pos: st.pos, seed: st.seed }; }
    };
  };
})();
