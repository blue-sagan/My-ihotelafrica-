/* Lazy Rust/WebAssembly accelerator for large dashboard datasets. */
(() => {
  let modulePromise;
  async function loadRust() {
    if (!modulePromise) {
      modulePromise = import('/wasm/ihotel-performance/ihotel_performance.js')
        .then(async module => {
          await module.default();
          return module;
        })
        .catch(error => {
          modulePromise = null;
          throw error;
        });
    }
    return modulePromise;
  }

  window.iHotelRust = Object.freeze({
    async dashboardSummary(input) {
      const module = await loadRust();
      return JSON.parse(module.dashboard_summary(JSON.stringify(input)));
    }
  });
})();
