import React, { useRef, useState } from 'react';
import {
  Shield,
  ShieldAlert,
  FileText,
  Upload,
  ChevronDown,
  Trash2,
  Sun,
  Moon,
  Globe,
  Sparkles,
  BookOpen,
  Wand2,
  MoreHorizontal,
  X,
} from 'lucide-react';
import { DentalCaseBundle, ThemeMode, LocaleMode } from '../types/dental';
import { getDisplayMetadata } from '../utils/anonymize';
import { tr } from '../utils/i18n';

interface HeaderProps {
  cases: DentalCaseBundle[];
  activeCase: DentalCaseBundle;
  onSelectCase: (caseId: string) => void;
  onImportCaseFiles: (files: FileList) => void;
  onDeleteCustomCase?: (caseId: string) => void;
  anonymizePatient: boolean;
  onToggleAnonymize: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  locale?: LocaleMode;
  onToggleLocale?: () => void;
  onOpenAskAi?: () => void;
  onOpenShowcase?: () => void;
  onOpenEditor?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  cases,
  activeCase,
  onSelectCase,
  onImportCaseFiles,
  onDeleteCustomCase,
  anonymizePatient,
  onToggleAnonymize,
  theme,
  onToggleTheme,
  locale = 'en',
  onToggleLocale,
  onOpenAskAi,
  onOpenShowcase,
  onOpenEditor,
}) => {
  const bundleInputRef = useRef<HTMLInputElement>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { assets } = activeCase;
  const displayMeta = getDisplayMetadata(activeCase.metadata, anonymizePatient);

  return (
    <header className="relative min-h-11 sm:min-h-14 pt-safe border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#090d16] px-2 sm:px-4 py-1.5 flex flex-nowrap sm:flex-wrap items-center justify-between flex-shrink-0 z-40 gap-x-1.5 sm:gap-x-2 gap-y-1.5 transition-colors">
      {/* Brand & Dynamic Case Selector */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-1 overflow-hidden">
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <div className="w-7 h-7 rounded-md bg-sky-500/15 dark:bg-sky-950/80 border border-sky-500/40 dark:border-sky-800/70 flex items-center justify-center text-sky-600 dark:text-sky-400 font-mono text-[10px] sm:text-[11px] font-bold">
            CAD
          </div>
          <div className="hidden sm:flex flex-col leading-none">
            <span className="font-semibold text-slate-900 dark:text-slate-100 text-xs sm:text-sm tracking-tight whitespace-nowrap">
              DentalCAD Pages
            </span>
            <span className="hidden lg:inline text-[10px] font-mono text-slate-500 dark:text-slate-400">
              3D Dental Workstation
            </span>
          </div>
        </div>

        <div className="h-4 w-px bg-slate-200 dark:bg-slate-800 hidden sm:block flex-shrink-0" />

        {/* Case Switcher Dropdown (Focused on Order ID & Procedure, not Patient Name) */}
        <div className="relative flex items-center min-w-0 flex-1 max-w-[190px] sm:max-w-[220px] md:max-w-xs">
          <select
            aria-label={tr(locale, '選擇臨床案例', 'Select clinical case')}
            value={activeCase.id}
            onChange={(e) => onSelectCase(e.target.value)}
            className="appearance-none w-full min-w-0 truncate bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-700 text-xs text-slate-800 dark:text-slate-200 font-mono rounded-md pl-2 pr-5 py-1.5 sm:py-1 cursor-pointer transition-colors tabular-nums"
          >
            {cases.map((c) => (
              <option key={c.id} value={c.id}>
                #{c.metadata.orderId} · {c.metadata.procedure}
              </option>
            ))}
          </select>
          <ChevronDown className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 pointer-events-none absolute right-1" />
        </div>

        <div className="hidden xl:flex items-center space-x-1.5 flex-shrink-0">
          <span className="px-2 py-0.5 rounded bg-sky-500/15 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 border border-sky-500/30 dark:border-sky-800/60 text-[11px] font-medium">
            {displayMeta.procedureType}
          </span>
          <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700/60 text-[11px]">
            {tr(locale, '掃描', 'Scan')}: {displayMeta.scanDate}
          </span>
        </div>
      </div>

      {/* Actions: Slim single-row on phones (Load + AI + More Menu); full toolbar on sm+ tablets/foldables/desktop */}
      <div className="flex items-center gap-1 sm:gap-1.5 flex-shrink-0 justify-end">
        {activeCase.source === 'custom' && onDeleteCustomCase && (
          <button
            type="button"
            data-testid="header-clear-saved-btn"
            onClick={() => onDeleteCustomCase(activeCase.id)}
            className="hidden sm:flex items-center gap-1 px-2 py-1 rounded text-xs bg-red-100 dark:bg-red-950/50 hover:bg-red-200 dark:hover:bg-red-900/70 border border-red-300 dark:border-red-800/60 text-red-600 dark:text-red-300 transition-colors whitespace-nowrap flex-shrink-0"
            title={tr(locale, '清除此案例存檔', 'Clear saved case')}
          >
            <Trash2 className="w-3.5 h-3.5 flex-shrink-0" />
            <span>{tr(locale, '清除存檔', 'Clear Saved')}</span>
          </button>
        )}
        {/* Load External Case Bundle Button */}
        <input
          ref={bundleInputRef}
          data-testid="header-file-input"
          type="file"
          multiple
          accept=".zip,.stl,.xml,.jpg,.jpeg,.png,.pdf,.html,application/zip,application/x-zip-compressed,model/stl,application/sla,application/vnd.ms-pki.stl,application/octet-stream,image/*,application/pdf,text/xml,application/xml"
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onImportCaseFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />
        <button
          type="button"
          data-testid="header-upload-btn"
          onClick={() => bundleInputRef.current?.click()}
          className="flex items-center space-x-1 sm:space-x-1.5 px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-md sm:rounded text-xs bg-sky-600 hover:bg-sky-500 text-white shadow-sm transition-colors font-medium whitespace-nowrap flex-shrink-0"
          title={tr(
            locale,
            '選擇 .zip 壓縮檔或 STL / XML / JPG / PDF 口掃檔案加載',
            'Load .zip archive or STL / XML / JPG / PDF scanner files'
          )}
        >
          <Upload className="w-3.5 h-3.5 flex-shrink-0" />
          <span className="hidden xs:inline sm:inline">{tr(locale, '加載', 'Load')}</span>
        </button>

        {/* Privacy Anonymize Toggle (Inline on sm+, inside More Menu on phones) */}
        <button
          type="button"
          data-testid="header-privacy-toggle-btn"
          onClick={onToggleAnonymize}
          className={`hidden sm:flex items-center space-x-1.5 px-2.5 py-1 rounded text-xs transition-colors border flex-shrink-0 ${
            anonymizePatient
              ? 'bg-amber-500/15 dark:bg-amber-950/50 border-amber-500/40 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 hover:bg-amber-500/25 dark:hover:bg-amber-900/60'
              : 'bg-slate-100 dark:bg-slate-900 border-slate-300 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800'
          }`}
          title={
            anonymizePatient
              ? tr(
                  locale,
                  '目前為匿名保護模式（已遮罩病患、醫師與醫療機構名稱），點擊可顯示完整資訊',
                  'Privacy protection active (patient, doctor & clinic masked). Click to show raw info.'
                )
              : tr(
                  locale,
                  '點擊開啟匿名保護模式（遮罩病患、醫師與醫療機構名稱）',
                  'Click to enable privacy protection (mask patient, doctor & clinic names)'
                )
          }
        >
          {anonymizePatient ? (
            <ShieldAlert className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
          ) : (
            <Shield className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
          )}
          <span className="hidden lg:inline">
            {anonymizePatient
              ? tr(locale, '匿名已啟用', 'Anonymized')
              : tr(locale, '顯示原始個資', 'Raw PHI Visible')}
          </span>
        </button>

        {/* Prescription PDF Link */}
        {assets.rxPdfUrl && (
          <a
            href={assets.rxPdfUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden sm:flex items-center space-x-1 px-2.5 py-1 rounded text-xs bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors"
            title={tr(
              locale,
              `開啟處方 PDF (${assets.rxPdfFileName || 'Rx.pdf'})`,
              `Open Rx PDF (${assets.rxPdfFileName || 'Rx.pdf'})`
            )}
          >
            <FileText className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
            <span>{tr(locale, '處方箋 PDF', 'Rx PDF')}</span>
          </a>
        )}

        {/* English / Traditional Chinese Language Switcher */}
        {onToggleLocale && (
          <button
            type="button"
            data-testid="locale-toggle-btn"
            onClick={onToggleLocale}
            className="hidden sm:flex items-center gap-1 px-2 py-1 rounded text-xs font-mono bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors flex-shrink-0"
            title={
              locale === 'zh-TW'
                ? 'Switch interface language to English (EN)'
                : '切換介面語系為繁體中文 (zh-TW)'
            }
          >
            <Globe className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400" />
            <span>{locale === 'zh-TW' ? 'EN' : '中文'}</span>
          </button>
        )}

        {/* Light / Dark Theme Toggle */}
        <button
          type="button"
          data-testid="theme-toggle-btn"
          onClick={onToggleTheme}
          className="hidden sm:flex items-center gap-1 px-2 py-1 rounded text-xs bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors flex-shrink-0"
          title={
            theme === 'dark'
              ? tr(locale, '切換為亮色佈景 (Light Mode)', 'Switch to Light Mode')
              : tr(locale, '切換為暗色佈景 (Dark Mode)', 'Switch to Dark Mode')
          }
        >
          {theme === 'dark' ? (
            <>
              <Sun className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden lg:inline">{tr(locale, '亮色', 'Light')}</span>
            </>
          ) : (
            <>
              <Moon className="w-3.5 h-3.5 text-sky-600" />
              <span className="hidden lg:inline">{tr(locale, '暗色', 'Dark')}</span>
            </>
          )}
        </button>

        {/* 3D Tooth & Model Editor Header Button (Inline on sm+, reachable via Editor tab & 3D pill on phones) */}
        {onOpenEditor && (
          <button
            type="button"
            data-testid="header-editor-btn"
            onClick={onOpenEditor}
            className="hidden sm:flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white shadow-sm transition-colors whitespace-nowrap flex-shrink-0"
            title={tr(
              locale,
              '開啟 3D 齒列互動編輯器（牙位辨識、拔牙癒合、拖動排牙、牙齒庫）',
              'Open 3D Tooth & Model Editor (Segmentation, Extraction, Dragging, Crown Library)'
            )}
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span>{tr(locale, '編輯', 'Edit')}</span>
          </button>
        )}

        {/* Feature Showcase & Interactive Guide Button */}
        {onOpenShowcase && (
          <button
            type="button"
            data-testid="header-showcase-btn"
            onClick={onOpenShowcase}
            className="hidden sm:flex items-center gap-1 px-2 py-1 rounded text-xs font-medium bg-cyan-500/15 dark:bg-cyan-950/60 hover:bg-cyan-500/25 dark:hover:bg-cyan-900/70 border border-cyan-500/40 dark:border-cyan-800/60 text-cyan-700 dark:text-cyan-300 transition-colors whitespace-nowrap flex-shrink-0"
            title={tr(
              locale,
              '開啟功能展示與互動導覽 (Feature Showcase)',
              'Open Interactive Feature Showcase & Tour'
            )}
          >
            <BookOpen className="w-3.5 h-3.5 text-cyan-500 dark:text-cyan-400" />
            <span className="lg:hidden">{tr(locale, '導覽', 'Tour')}</span>
            <span className="hidden lg:inline">{tr(locale, '功能介紹', 'Features')}</span>
          </button>
        )}

        {/* Ask AI Assistant Button (Always visible on all screen sizes) */}
        {onOpenAskAi && (
          <button
            type="button"
            data-testid="header-ask-ai-btn"
            onClick={onOpenAskAi}
            className="flex items-center gap-1 px-2 py-1.5 sm:py-1 rounded-md sm:rounded text-xs font-medium bg-emerald-500/15 dark:bg-emerald-950/60 hover:bg-emerald-500/25 dark:hover:bg-emerald-900/70 border border-emerald-500/40 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300 transition-colors whitespace-nowrap flex-shrink-0"
            title={tr(
              locale,
              '開啟 Ask AI 助手 (支援 local ai-proxy 與 MCP Pages)',
              'Open Ask AI Assistant (supports local ai-proxy & MCP Pages)'
            )}
          >
            <Sparkles className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400" />
            <span className="sm:hidden">AI</span>
            <span className="hidden sm:inline">Ask AI</span>
          </button>
        )}

        {/* Mobile Overflow Menu Trigger (Replaces 6 noisy header pills on phones!) */}
        <button
          type="button"
          data-testid="header-mobile-menu-btn"
          onClick={() => setMobileMenuOpen((v) => !v)}
          aria-expanded={mobileMenuOpen}
          aria-label={tr(locale, '更多選項', 'More options')}
          className="flex sm:hidden items-center justify-center p-1.5 rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors flex-shrink-0"
        >
          {mobileMenuOpen ? <X className="w-4 h-4" /> : <MoreHorizontal className="w-4 h-4" />}
        </button>

        {/* GitHub link */}
        <a
          href="https://github.com/yongjhih/dentalcad-pages"
          target="_blank"
          rel="noopener noreferrer"
          className="hidden sm:inline-flex p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors"
          title={tr(locale, '檢視 GitHub 倉庫原始碼', 'View source repository on GitHub')}
        >
          <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fillRule="evenodd"
              clipRule="evenodd"
              d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
            />
          </svg>
        </a>
      </div>
      {/* Mobile Overflow Menu Popover */}
      {mobileMenuOpen && (
        <>
          <div
            className="fixed inset-0 z-40 sm:hidden"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div
            data-testid="header-mobile-menu-popover"
            className="sm:hidden absolute right-2 top-full mt-1.5 w-56 z-50 rounded-xl bg-white/98 dark:bg-[#0f172a]/98 border border-slate-200 dark:border-slate-800 shadow-2xl backdrop-blur-md p-1.5 space-y-1 text-xs"
          >
            {onOpenEditor && (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenEditor();
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left font-medium text-violet-700 dark:text-violet-300 hover:bg-violet-500/10 transition-colors"
              >
                <Wand2 className="w-4 h-4" />
                <span>{tr(locale, '開啟 3D 齒列編輯器', 'Open 3D Tooth Editor')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onToggleAnonymize();
                setMobileMenuOpen(false);
              }}
              className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <span className="flex items-center gap-2.5">
                {anonymizePatient ? (
                  <ShieldAlert className="w-4 h-4 text-amber-500" />
                ) : (
                  <Shield className="w-4 h-4 text-slate-400" />
                )}
                <span>{tr(locale, 'Zero-PHI 匿名保護', 'Zero-PHI Privacy')}</span>
              </span>
              <span className="text-[10px] font-mono text-amber-600 dark:text-amber-400">
                {anonymizePatient ? 'ON' : 'OFF'}
              </span>
            </button>
            {onToggleLocale && (
              <button
                type="button"
                onClick={() => {
                  onToggleLocale();
                  setMobileMenuOpen(false);
                }}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <span className="flex items-center gap-2.5">
                  <Globe className="w-4 h-4 text-sky-500" />
                  <span>{tr(locale, '介面語系', 'Language')}</span>
                </span>
                <span className="text-[11px] font-mono text-slate-500">
                  {locale === 'zh-TW' ? 'EN' : '中文'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onToggleTheme();
                setMobileMenuOpen(false);
              }}
              className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <span className="flex items-center gap-2.5">
                {theme === 'dark' ? (
                  <Sun className="w-4 h-4 text-amber-400" />
                ) : (
                  <Moon className="w-4 h-4 text-sky-500" />
                )}
                <span>
                  {theme === 'dark'
                    ? tr(locale, '切換亮色主題', 'Light Theme')
                    : tr(locale, '切換暗色主題', 'Dark Theme')}
                </span>
              </span>
            </button>
            {onOpenShowcase && (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenShowcase();
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/10 transition-colors"
              >
                <BookOpen className="w-4 h-4" />
                <span>{tr(locale, '功能介紹與互動導覽', 'Feature Showcase')}</span>
              </button>
            )}
            {assets.rxPdfUrl && (
              <a
                href={assets.rxPdfUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setMobileMenuOpen(false)}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <FileText className="w-4 h-4 text-slate-400" />
                <span>{tr(locale, '處方箋 PDF', 'Rx PDF')}</span>
              </a>
            )}
            {activeCase.source === 'custom' && onDeleteCustomCase && (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onDeleteCustomCase(activeCase.id);
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                <span>{tr(locale, '清除此案例存檔', 'Clear Saved Case')}</span>
              </button>
            )}
          </div>
        </>
      )}
    </header>
  );
};
