import { Toaster } from 'sonner';

export default function Toasts() {
  return <Toaster position="top-center" richColors closeButton toastOptions={{ style: { borderRadius: 16, fontFamily: 'var(--font)' } }} />;
}
