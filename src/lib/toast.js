// Lazy toast proxy: `sonner` loads after first paint instead of in the app's first-load bundle.
// Calls made before it loads are queued and replayed.
let sonner = null;
const queue = [];
const load = () =>
  import('sonner').then((m) => {
    sonner = m;
    for (const [method, args] of queue.splice(0)) (method ? m.toast[method] : m.toast)(...args);
    return m;
  });
const call = (method) => (...args) => {
  if (sonner) return method ? sonner.toast[method](...args) : sonner.toast(...args);
  queue.push([method, args]);
  load();
};
export const toast = Object.assign(call(null), { success: call('success'), error: call('error'), info: call('info'), warning: call('warning'), dismiss: call('dismiss') });
export const loadToaster = load;
