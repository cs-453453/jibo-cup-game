// Some embedded WebViews (including older robot runtimes) don't expose
// requestAnimationFrame. Provide the vendor-prefixed implementation or a
// timer fallback before the game starts its render loop.
(function (w) {
  if (!w.requestAnimationFrame) {
    w.requestAnimationFrame = w.webkitRequestAnimationFrame ||
      w.mozRequestAnimationFrame || w.msRequestAnimationFrame ||
      function (callback) {
        return w.setTimeout(function () { callback(Date.now()); }, 16);
      };
  }
})(window);
