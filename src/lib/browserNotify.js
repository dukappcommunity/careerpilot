// Browser Notification API (with permission) while a tab is open. No service-worker push.
export const canNotify = () => typeof window !== 'undefined' && 'Notification' in window;

export async function requestPermission() {
  if (!canNotify()) return 'unsupported';
  if (Notification.permission !== 'default') return Notification.permission;
  return Notification.requestPermission();
}

export function showBrowserNotification(title, { body, link } = {}) {
  if (!canNotify() || Notification.permission !== 'granted' || document.visibilityState === 'visible') return;
  const n = new Notification(title, { body, icon: '/favicon.svg', tag: link ?? title });
  n.onclick = () => {
    window.focus();
    if (link) window.location.assign(link);
    n.close();
  };
}
