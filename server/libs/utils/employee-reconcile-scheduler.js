'use strict';

/**
 * 每租户防抖 + 串行 reconcile 调度。多实例不共享队列；依赖 ensure 幂等。
 */

const DEFAULT_DEBOUNCE_MS = 3000;

const createEmployeeReconcileScheduler = ({ reconcile, debounceMs = DEFAULT_DEBOUNCE_MS, log }) => {
  const states = new Map();

  const getState = tenantId => {
    const key = String(tenantId);
    if (!states.has(key)) {
      states.set(key, { timer: null, running: false, dirty: false });
    }
    return states.get(key);
  };

  const run = async tenantId => {
    const key = String(tenantId);
    const state = getState(key);
    if (state.running) {
      state.dirty = true;
      return;
    }
    state.running = true;
    state.dirty = false;
    try {
      await reconcile(key);
    } catch (err) {
      log && log.warn && log.warn({ err, tenantId: key }, 'employee reconcile failed');
    } finally {
      state.running = false;
      if (state.dirty) {
        state.dirty = false;
        schedule(key);
      }
    }
  };

  const schedule = tenantId => {
    if (tenantId == null || tenantId === '') {
      return;
    }
    const key = String(tenantId);
    const state = getState(key);
    if (state.timer) {
      clearTimeout(state.timer);
    }
    state.timer = setTimeout(() => {
      state.timer = null;
      run(key);
    }, debounceMs);
    if (typeof state.timer.unref === 'function') {
      state.timer.unref();
    }
  };

  return { schedule, runNow: run };
};

module.exports = { createEmployeeReconcileScheduler, DEFAULT_DEBOUNCE_MS };
