import * as React from 'react';
import { color, font, radius } from '../tokens';
import { AgentMark } from './AgentMark';
import type { TabItem } from './TabBar';

export interface MenuDockProps {
  tabs: TabItem[];
  activeId: string;
  onSelect: (id: string) => void;
  /** Accent of the page's agent. Fills the Menu button and the send button. */
  accent?: string;
  /** Leave the agent out where another composer owns the screen. */
  agentName?: string;
  agentGlyph?: React.ReactNode;
  /** Send what was typed. Empty text never fires. */
  onAsk?: (text: string) => void;
  /** Open the chat without asking anything. */
  onOpenAgent?: () => void;
  disabled?: boolean;
}

/**
 * New component justification: TabBar plus a floating agent mark is two things
 * at the bottom of the phone, and the mark has no words. This is one line that
 * does both: Menu on the left opens the places as a list, and asking the
 * page's agent is on the right. The button says Menu, not the page's name,
 * because a name there reads as a label and not as something to press.
 * Operator pick, 2026-12-28.
 */
export function MenuDock({
  tabs, activeId, onSelect, accent = color.gold,
  agentName, agentGlyph, onAsk, onOpenAgent, disabled = false,
}: MenuDockProps) {
  const [open, setOpen] = React.useState(false);
  const [text, setText] = React.useState('');
  const menuRef = React.useRef<HTMLButtonElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  const listId = React.useId();
  const ready = Boolean(text.trim());
  const waiting = tabs.reduce((sum, tab) => sum + (tab.id === activeId ? 0 : tab.badge ?? 0), 0);
  const count = (n: number) => (n > 99 ? '99+' : n);
  const canAsk = Boolean(agentName && onAsk);

  React.useEffect(() => {
    if (open) listRef.current?.querySelector<HTMLElement>('[aria-current]')?.focus();
  }, [open]);

  const badge: React.CSSProperties = {
    flexShrink: 0, minWidth: 22, height: 22, boxSizing: 'border-box', padding: '0 6px', display: 'grid', placeItems: 'center',
    borderRadius: radius.pill, background: color.pink, color: color.smoke, fontFamily: font.body, fontSize: 13, fontWeight: 700, lineHeight: 1,
  };

  return (
    <nav
      aria-label="Portal navigation"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        event.stopPropagation();
        setOpen(false);
        menuRef.current?.focus();
      }}
      style={{ position: 'relative', zIndex: open ? 40 : 2, flexShrink: 0, padding: 'var(--space-3) var(--space-1) var(--space-4)', background: 'linear-gradient(180deg,rgba(16,16,16,0),#0B0B0B 46%)' }}
    >
      {open ? (
        <>
          <div aria-hidden="true" onClick={() => setOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: -1, background: 'rgba(0,0,0,.6)' }} />
          <div
            ref={listRef}
            id={listId}
            style={{ position: 'absolute', left: 'var(--space-3)', right: 'var(--space-3)', bottom: 'calc(100% - var(--space-1))', padding: 6, borderRadius: 24, background: '#1d1b18', border: `1px solid ${color.panelBorder}`, boxShadow: '0 -10px 34px rgba(0,0,0,.7)' }}
          >
            {tabs.map((tab) => {
              const here = tab.id === activeId;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-current={here ? 'page' : undefined}
                  onClick={() => { setOpen(false); if (!here) onSelect(tab.id); }}
                  style={{ width: '100%', minHeight: 58, display: 'flex', alignItems: 'center', gap: 14, padding: '6px 16px', border: 0, borderRadius: 18, background: here ? 'rgba(226,218,194,.08)' : 'transparent', color: here ? accent : '#b3aa9b', fontFamily: font.body, textAlign: 'left', cursor: 'pointer' }}
                >
                  {tab.icon ? <span aria-hidden="true" style={{ display: 'flex' }}>{tab.icon}</span> : null}
                  <span style={{ flex: 1, minWidth: 0, display: 'grid', gap: 1 }}>
                    <strong style={{ fontSize: 17, color: here ? accent : color.text }}>{tab.label}</strong>
                    <small style={{ fontSize: 14, color: '#b3aa9b' }}>{here ? 'You are here' : tab.hint}</small>
                  </span>
                  {tab.badge ? <span aria-label={`${tab.badge} unread`} style={badge}>{count(tab.badge)}</span> : null}
                </button>
              );
            })}
          </div>
        </>
      ) : null}

      <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: canAsk ? 'auto' : 'fit-content', height: 50, boxSizing: 'border-box', margin: '0 var(--space-2)', padding: 3, borderRadius: radius.pill, background: 'linear-gradient(180deg,#262420,#171613)', boxShadow: 'inset 0 1px 0 rgba(226,218,194,.14),0 12px 22px -8px rgba(0,0,0,.8)' }}>
        <button
          ref={menuRef}
          type="button"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          onClick={() => setOpen((current) => !current)}
          style={{ position: 'relative', flexShrink: 0, minHeight: 44, display: 'flex', alignItems: 'center', gap: 9, padding: '0 16px 0 14px', border: 0, borderRadius: radius.pill, background: accent, color: '#17120c', fontFamily: font.body, fontSize: 16, fontWeight: 700, cursor: 'pointer' }}
        >
          <span aria-hidden="true" style={{ width: 18, height: 12, boxSizing: 'border-box', borderTop: '2px solid', borderBottom: '2px solid', background: 'linear-gradient(currentColor,currentColor) 0 50%/100% 2px no-repeat' }} />
          {open ? 'Close' : 'Menu'}
          {waiting && !open ? <span aria-label={`${waiting} waiting`} style={{ ...badge, position: 'absolute', top: -9, right: -4 }}>{count(waiting)}</span> : null}
        </button>
        {canAsk ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!ready || disabled) return;
              onAsk?.(text.trim());
              setText('');
            }}
            style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center' }}
          >
            <input
              aria-label={`Ask ${agentName}`}
              placeholder={`Ask ${agentName}`}
              value={text}
              onChange={(event) => setText(event.target.value)}
              autoComplete="off"
              enterKeyHint="send"
              style={{ flex: 1, minWidth: 0, height: 44, boxSizing: 'border-box', padding: '0 8px 0 10px', border: 0, background: 'transparent', color: color.text, fontFamily: font.body, fontSize: 16 }}
            />
            {ready ? (
              <button
                type="submit"
                aria-label="Send"
                disabled={disabled}
                style={{ flexShrink: 0, width: 44, height: 44, padding: 0, border: 0, borderRadius: radius.pill, background: accent, color: '#17120c', fontSize: 19, fontWeight: 700, cursor: 'pointer', opacity: disabled ? .45 : 1 }}
              >
                ↑
              </button>
            ) : (
              <button
                type="button"
                aria-label={`Open ${agentName} chat`}
                onClick={onOpenAgent}
                style={{ flexShrink: 0, width: 44, height: 44, padding: 0, border: 0, borderRadius: radius.pill, background: 'transparent', cursor: 'pointer', display: 'grid', placeItems: 'center' }}
              >
                <AgentMark glyph={agentGlyph} accent={accent} scale={28} />
              </button>
            )}
          </form>
        ) : null}
      </div>
    </nav>
  );
}
