import * as React from 'react';
import { color, font, radius } from '../tokens';
import { Button } from './Button';
import { Panel } from './Panel';
import { StatusText } from './Badge';
import { TextArea } from './TextArea';

/**
 * One reply to one client: their last messages, the words, photos and Send.
 * The agent can write the words, but only the person's press sends them.
 *
 * Presentational: the host loads the messages, holds the draft and sends.
 */

export interface ReplyCardLine {
  id: string;
  mine: boolean;
  /** What to call the sender: "You", or the client's name. */
  from: React.ReactNode;
  when?: React.ReactNode;
  words?: React.ReactNode;
  /** Photos and files on the message, drawn by the host. */
  media?: React.ReactNode;
}

export interface ReplyCardProps {
  /** Who gets it. */
  name: string;
  /** Oldest first. Null while they load. */
  lines: readonly ReplyCardLine[] | null;
  words: string;
  onWords: (words: string) => void;
  state: 'ready' | 'sending' | 'sent';
  onSend: () => void;
  canSend: boolean;
  /** Something the person should know before sending, or why it did not go. */
  problem?: React.ReactNode;
  /** The photo button. */
  photoButton?: React.ReactNode;
  /** Photos picked so far. */
  photos?: React.ReactNode;
  onOpen?: () => void;
}

const line: React.CSSProperties = { margin: 0, fontFamily: font.body, fontSize: 'var(--text-sm)', lineHeight: 1.5, color: color.text, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' };
const small: React.CSSProperties = { fontFamily: font.body, fontSize: 'var(--text-xs)', color: color.textMuted };
const say: React.CSSProperties = { whiteSpace: 'normal', overflowWrap: 'anywhere', textTransform: 'none', letterSpacing: 0 };

export function ReplyCard({ name, lines, words, onWords, state, onSend, canSend, problem, photoButton, photos, onOpen }: ReplyCardProps) {
  const sent = state === 'sent';
  return (
    <Panel role="group" aria-label={`Reply to ${name}`} style={{ gap: 'var(--space-3)', padding: 'var(--space-4)' }}>
      <strong style={{ fontFamily: font.display, fontSize: 'var(--text-base)', lineHeight: 1.25, color: color.text, overflowWrap: 'anywhere' }}>
        {sent ? `Sent to ${name}` : `Reply to ${name}`}
      </strong>

      {lines === null ? <span style={small}>Loading the conversation.</span> : null}
      {lines?.length ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
          {lines.map((item) => (
            <div
              key={item.id}
              style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)', padding: 'var(--space-2) var(--space-3)', borderRadius: radius.md, background: item.mine ? color.bgHover : color.bgDark }}
            >
              <span style={small}>{item.from}{item.when ? <> · {item.when}</> : null}</span>
              {item.words ? <p style={line}>{item.words}</p> : null}
              {item.media}
            </div>
          ))}
        </div>
      ) : null}

      {sent ? null : (
        <>
          <TextArea
            label="Your reply"
            rows={3}
            value={words}
            disabled={state === 'sending'}
            onChange={(event) => onWords(event.target.value)}
          />
          {photos}
        </>
      )}

      {problem ? <div role="alert"><StatusText tone="pending" style={say}>{problem}</StatusText></div> : null}

      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
        {sent ? null : (
          <>
            {photoButton}
            <Button type="button" onClick={onSend} disabled={!canSend || state === 'sending'}>
              {state === 'sending' ? 'Sending' : 'Send'}
            </Button>
          </>
        )}
        {onOpen ? <Button type="button" variant="ghost" size="sm" onClick={onOpen}>Open conversation</Button> : null}
      </div>
    </Panel>
  );
}
