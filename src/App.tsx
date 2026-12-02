import React, {useState} from 'react';
import {CopyCheck, Gauge, Sparkles} from 'lucide-react';
import {DpiEnhancerTab} from '@/src/components/DpiEnhancerTab';
import {DuplicateScannerTab} from '@/src/components/DuplicateScannerTab';
import {MediaCompressorTab} from '@/src/components/MediaCompressorTab';
import {
  OfflineIndicator,
  PWAInstallButton,
} from '@/src/components/PWAInstallButton';
import {handleRevealPointerMove} from '@/src/utils/reveal';

type ActiveTab = 'duplicates' | 'compressor' | 'enhancer';

const NAV_ITEMS: Array<{
  id: ActiveTab;
  label: string;
  mobileLabel: string;
  icon: React.ComponentType<{className?: string}>;
}> = [
  {
    id: 'duplicates',
    label: 'فلترة المكرر',
    mobileLabel: 'فلترة المكرر',
    icon: CopyCheck,
  },
  {
    id: 'compressor',
    label: 'ضغط الميديا',
    mobileLabel: 'ضغط الميديا',
    icon: Gauge,
  },
  {
    id: 'enhancer',
    label: 'تحسين 300 DPI & PDF',
    mobileLabel: '300 DPI & PDF',
    icon: Sparkles,
  },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('duplicates');

  return (
    <div className="relative min-h-dvh flex flex-col text-slate-100 overflow-x-hidden">
      {/* Ambient Windows 10 Fluent Blue Light Orbs */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden -z-10"
      >
        <div className="absolute -top-32 -right-24 h-[420px] w-[420px] rounded-full bg-sky-500/18 blur-[120px]" />
        <div className="absolute top-1/3 -left-32 h-[380px] w-[380px] rounded-full bg-blue-600/20 blur-[130px]" />
        <div className="absolute -bottom-32 right-1/4 h-[360px] w-[360px] rounded-full bg-cyan-500/14 blur-[120px]" />
      </div>

      {/* Top Glass Header */}
      <header className="sticky top-0 z-30 fluent-acrylic-strong border-b border-sky-400/20">
        <div className="mx-auto max-w-6xl px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-4 sm:gap-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('duplicates');
            }}
            className="text-base sm:text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            نقاء ميديا برو
          </a>

          <nav
            aria-label="الأدوات الرئيسية"
            className="hidden md:flex items-center gap-2"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  onPointerMove={handleRevealPointerMove}
                  className={`fluent-reveal inline-flex min-h-[42px] items-center gap-2 rounded-xl border px-3.5 py-2 text-xs lg:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'border-sky-400/70 bg-sky-500/25 text-white shadow-[0_0_16px_rgba(0,168,255,0.3)]'
                      : 'border-transparent bg-transparent text-slate-300 hover:text-white hover:border-sky-400/30'
                  }`}
                >
                  <Icon className="h-4 w-4 text-sky-300 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            <PWAInstallButton />
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 w-full mx-auto max-w-6xl px-3 sm:px-6 pt-5 pb-8">
        <div className={activeTab === 'duplicates' ? 'block' : 'hidden'}>
          <DuplicateScannerTab />
        </div>
        <div className={activeTab === 'compressor' ? 'block' : 'hidden'}>
          <MediaCompressorTab />
        </div>
        <div className={activeTab === 'enhancer' ? 'block' : 'hidden'}>
          <DpiEnhancerTab />
        </div>
      </main>

      {/* Footer Signature */}
      <footer className="border-t border-sky-400/15 bg-slate-950/55 backdrop-blur-md pb-20 md:pb-0">
        <div className="mx-auto max-w-6xl px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-400">
          <span>معالجة وسائط محلية 100% داخل المتصفح دون اتصال أو خوادم</span>
          <span dir="ltr" className="font-tech text-sky-200/90">
            Developed by Amir Lamay | Offline Engine
          </span>
        </div>
      </footer>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="التنقل السريع"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 fluent-acrylic-strong border-t border-sky-400/25"
      >
        <div className="grid grid-cols-3 h-16 items-center">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex min-h-[48px] flex-col items-center justify-center gap-1 px-1 transition cursor-pointer ${
                  isActive ? 'text-sky-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon
                  className={`h-5 w-5 ${
                    isActive ? 'text-sky-300' : 'text-slate-400'
                  }`}
                />
                <span className="text-[11px] font-semibold leading-none whitespace-nowrap">
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <OfflineIndicator />
    </div>
  );
}
