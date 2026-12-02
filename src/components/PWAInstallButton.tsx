import React, {useEffect, useState} from 'react';
import {Download, Share, Smartphone, WifiOff, X} from 'lucide-react';
import {handleRevealPointerMove} from '@/src/utils/reveal';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{outcome: 'accepted' | 'dismissed'; platform: string}>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as {standalone?: boolean}).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const {outcome} = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: !!deferredPrompt,
    isInstalled,
    isIOS,
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

export const PWAInstallButton: React.FC = () => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        onPointerMove={handleRevealPointerMove}
        className="fluent-reveal inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-sky-400/50 bg-sky-500/20 px-3.5 py-2 text-xs sm:text-sm font-semibold text-sky-100 whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="h-4 w-4 text-sky-300" />
        <span>تثبيت التطبيق</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          onPointerMove={handleRevealPointerMove}
          className="fluent-reveal inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-sky-400/40 bg-sky-500/15 px-3 py-2 text-xs font-semibold text-sky-100 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Smartphone className="h-4 w-4 text-sky-300" />
          <span>تثبيت iOS</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
            <div className="fluent-acrylic-strong w-full max-w-sm rounded-2xl p-5 shadow-2xl">
              <div className="flex items-center justify-between border-b border-sky-400/20 pb-3">
                <h3 className="text-base font-bold text-white">
                  تثبيت التطبيق على iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="إغلاق"
                  className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-300 hover:bg-sky-500/20 hover:text-white cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <ol className="mt-4 space-y-3 text-sm leading-relaxed text-slate-200">
                <li className="flex items-start gap-2.5">
                  <span className="font-tech flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-sky-500/25 text-xs font-bold text-sky-300">
                    1
                  </span>
                  <span>
                    اضغط على أيقونة <strong className="text-sky-300">المشاركة</strong>{' '}
                    (<Share className="inline h-4 w-4 text-sky-300" />) في شريط Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-tech flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-sky-500/25 text-xs font-bold text-sky-300">
                    2
                  </span>
                  <span>
                    مرر للأسفل واختر{' '}
                    <strong className="text-sky-300">إضافة إلى الشاشة الرئيسية</strong>.
                  </span>
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="fluent-reveal mt-5 w-full min-h-[44px] rounded-xl border border-sky-400/40 bg-sky-500/25 text-sm font-semibold text-white cursor-pointer"
              >
                فهمت
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fluent-acrylic-strong fixed bottom-20 md:bottom-12 left-4 z-40 flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold text-amber-200 shadow-lg border-amber-400/40"
    >
      <WifiOff className="h-4 w-4 text-amber-300 shrink-0" />
      <span>وضع عدم الاتصال — يعمل المحرك محلياً بالكامل</span>
    </div>
  );
};
