/**
 * Consumer-only type boundary for the read-only @ryozan/ui source package.
 * The supplied package currently exposes TSX whose DOM prop names conflict with React 19;
 * Vite still resolves and renders the package itself, while this file keeps app typechecking local.
 */
import type * as React from 'react'

export interface SessionPassRow {
  label: React.ReactNode
  value: React.ReactNode
  valueColor?: string
}

export interface AvatarProps extends React.HTMLAttributes<HTMLSpanElement> {
  src?: string
  initial?: string
  diameter?: number
  ringColor?: string
  dashed?: boolean
}

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label: string
  badge?: number
  shape?: 'card' | 'pill'
}

export interface PageTitleProps extends React.HTMLAttributes<HTMLElement> {
  meta?: React.ReactNode
  action?: React.ReactNode
  as?: 'h1' | 'h2' | 'div'
  compact?: boolean
}

export interface SectionLabelProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: 'muted' | 'gold' | 'ghost' | 'ink'
  scale?: 'sm' | 'md' | 'lg'
}

export interface SessionPassProps {
  eyebrow: React.ReactNode
  titleTop: React.ReactNode
  titleAccent: React.ReactNode
  rows: SessionPassRow[]
  status?: React.ReactNode
  statusTone?: BadgeTone
  ctaLabel?: React.ReactNode
  onCta?: () => void
  secondaryLabel?: React.ReactNode
  onSecondary?: () => void
  railVariant?: 'stub' | 'date'
  date?: { month: string; day: string; weekday: string; note?: React.ReactNode }
  /** Letters set down the vertical stub. */
  brand?: string
  style?: React.CSSProperties
}

export interface QuickTileProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'value'> {
  label: React.ReactNode
  value: React.ReactNode
  background?: string
  valueColor?: string
  labelColor?: string
}

export interface AgentMarkProps extends React.HTMLAttributes<HTMLSpanElement> {
  glyph: React.ReactNode
  accent?: string
  scale?: number
  flipped?: boolean
}

export interface TabItem {
  id: string
  label: string
  icon?: React.ReactNode
  badge?: number
  hint?: string
}

export interface TabBarProps extends Omit<React.HTMLAttributes<HTMLElement>, 'onSelect'> {
  tabs: TabItem[]
  activeId: string
  onSelect: (id: string) => void
  accent?: string
  accentRgb?: string
}

export interface ScheduleEntry {
  id: string
  time: React.ReactNode
  label: React.ReactNode
  state?: React.ReactNode
  stateColor?: string
  actionLabel?: React.ReactNode
  onAction?: () => void
  onSelect?: () => void
  dim?: boolean
}

export interface HomeTile {
  id: string
  label: React.ReactNode
  value: React.ReactNode
  background?: string
  valueColor?: string
  labelColor?: string
  onSelect?: () => void
}

export type DeckCardLook = 'huddl' | 'courier' | 'hustl' | 'codex' | 'club' | 'house'

export interface DeckCardProps {
  look: DeckCardLook
  eyebrow: React.ReactNode
  meta?: React.ReactNode
  title: React.ReactNode
  detail?: React.ReactNode
  rows?: Array<{ label: React.ReactNode; value: React.ReactNode; valueColor?: string }>
  quote?: React.ReactNode
  lines?: React.ReactNode[]
  images?: string[]
  ctaLabel: React.ReactNode
  onCta: (trigger: HTMLButtonElement) => void
  secondaryLabel?: React.ReactNode
  onSecondary?: () => void
  style?: React.CSSProperties
}

export interface CardDeckProps {
  label: string
  children?: React.ReactNode
}

export interface MenuDockProps {
  tabs: TabItem[]
  activeId: string
  onSelect: (id: string) => void
  accent?: string
  agentName?: string
  agentGlyph?: React.ReactNode
  onAsk?: (text: string) => void
  onOpenAgent?: () => void
  disabled?: boolean
}

export interface HomeScreenProps {
  role: 'staff' | 'collector'
  title: React.ReactNode
  meta?: React.ReactNode
  avatarSrc?: string
  onOpenAccount?: () => void
  headerAction?: React.ReactNode
  pass?: Omit<SessionPassProps, 'railVariant'>
  deck?: Array<DeckCardProps & { id: string }>
  deckLabel?: string
  tiles?: HomeTile[]
  today?: ScheduleEntry[]
  galaLine?: React.ReactNode
  galaGlyph?: React.ReactNode
  passRail?: 'stub' | 'date'
}

export interface AccountMenuRow {
  id: string
  label: React.ReactNode
  value?: React.ReactNode
  valueColor?: string
  onSelect?: () => void
  href?: string
  external?: boolean
}

export interface AccountMenuProps extends React.HTMLAttributes<HTMLDivElement> {
  userName: React.ReactNode
  roleLabel: React.ReactNode
  avatarSrc?: string
  rows: AccountMenuRow[]
  children?: React.ReactNode
}

export interface PortalShellProps {
  tabs: TabItem[]
  activeTab: string
  onSelectTab: (id: string) => void
  agentAccent?: string
  agentBloomRgb?: string
  agentGlyph?: React.ReactNode
  agentName?: string
  onOpenAgent?: () => void
  overlays?: React.ReactNode
  header?: React.ReactNode
  onAskAgent?: (text: string) => void
  agentBusy?: boolean
  field?: boolean
  children?: React.ReactNode
}

export interface ChatLine {
  id: string
  from: 'agent' | 'user'
  body: React.ReactNode
  presentation?: 'bubble' | 'card'
  animateReply?: boolean
}

export interface AgentChatSheetProps {
  open: boolean
  onClose: () => void
  agentName: string
  agentGlyph: React.ReactNode
  accent?: string
  accentRgb?: string
  status?: React.ReactNode
  lines: ChatLine[]
  starters?: Array<{ id: string; label: React.ReactNode; onSelect: () => void }>
  composer?: React.ReactNode
  dock?: React.ReactNode
  floatingAction?: React.ReactNode
  working?: boolean
  scrim?: boolean
  placement?: 'full' | 'page' | 'docked'
  dockedTop?: number | string
  dockedBottom?: number | string
  ariaLabel?: string
}

export interface ReceiptBlockProps extends React.HTMLAttributes<HTMLDivElement> {
  eyebrow: React.ReactNode
  headline?: React.ReactNode
  rows?: Array<{ label: React.ReactNode; value: React.ReactNode; valueColor?: string }>
  accent?: string
  note?: React.ReactNode
  children?: React.ReactNode
}

export type AgentToolTab = 'upload' | 'cards' | 'memory'

export type ActionCardShell = 'intake-docket' | 'chair-ticket' | 'receipt-tape' | 'courier-manifest' | 'heal-chart' | 'memory-shard'

export type NemotronManaPip = '⚡ Nano' | '👁️ Super-VL' | '🔥 Super' | '👑 Ultra'

export interface AgentActionCard {
  id: string
  name: React.ReactNode
  description: React.ReactNode
  shell: ActionCardShell
  manaPip?: NemotronManaPip
  nemotronModel?: string
  typeLine?: string
  oracleText?: string
  mcpTool?: string
}

export interface ActionCardProps {
  card: AgentActionCard
  agentName: string
  accent?: string
  accentRgb?: string
  onCommit?: () => void | Promise<void>
  commitLabel?: string
  onCast?: (card: AgentActionCard) => void | Promise<{ receiptId?: string; status?: string } | void>
  castReceiptId?: string | null
  children?: React.ReactNode
}

// Mirrors packages/ui/src/components/Chip.tsx ChipProps and ChipGroupProps.
export interface ChipProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-pressed'> {
  selected?: boolean
  accent?: string
  children?: React.ReactNode
}

export interface ChipGroupProps extends React.HTMLAttributes<HTMLDivElement> {
  label?: React.ReactNode
  children?: React.ReactNode
}

export type ButtonVariant = 'primary' | 'accent' | 'outline' | 'ghost' | 'danger'
export type ButtonSize = 'sm' | 'md' | 'lg'
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  shape?: 'pill' | 'card'
  fullWidth?: boolean
  children?: React.ReactNode
}

export interface AgentMemoryItem {
  id: string
  text: React.ReactNode
  source: React.ReactNode
  shared?: boolean
  onForget?: () => void
}

export interface AgentToolsProps {
  open: boolean
  onClose: () => void
  agentName: string
  agentGlyph: React.ReactNode
  accent?: string
  accentRgb?: string
  cards: AgentActionCard[]
  onCast: (card: AgentActionCard) => void
  onUpload?: (file: File) => void
  memory?: AgentMemoryItem[]
  initialTab?: AgentToolTab
  scrimTop?: string
  docked?: boolean
}

export interface TextFieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: React.ReactNode
  shape?: 'pill' | 'card'
  hint?: React.ReactNode
}

export interface TextAreaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: React.ReactNode
  hint?: React.ReactNode
}

export interface CheckboxProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: React.ReactNode
  hint?: React.ReactNode
}

export type BadgeTone = 'ok' | 'pending' | 'danger' | 'info' | 'gold' | 'neutral'

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone
  filled?: boolean
  children?: React.ReactNode
}

export interface ProductCardBadge {
  label: React.ReactNode
  tone?: BadgeTone
}

export interface ProductCardLink {
  href: string
  style: React.CSSProperties
  children: React.ReactNode
  tabIndex?: number
  'aria-hidden'?: boolean
}

export interface ProductCardProps extends Omit<React.HTMLAttributes<HTMLElement>, 'title'> {
  title: React.ReactNode
  href: string
  imageUrl?: string | null
  imageAlt: string
  kind?: React.ReactNode
  price: React.ReactNode
  shipsOn?: React.ReactNode
  badges?: ProductCardBadge[]
  inStock?: boolean
  aspect?: string
  addLabel?: React.ReactNode
  confirmOnAdd?: boolean
  addedLabel?: React.ReactNode
  notifyLabel?: React.ReactNode
  onAdd?: () => boolean | void
  onNotify?: () => void
  renderLink?: (link: ProductCardLink) => React.ReactNode
}

export interface ProductGalleryPhoto {
  url: string
  alt: string
}

export interface ProductGalleryProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  title: string
  photos: ProductGalleryPhoto[]
  aspect?: string
  initialIndex?: number
}

export type PanelSurface = 'raised' | 'flat' | 'well'
export type PanelRadius = 'md' | 'lg' | 'xl'

export interface PanelProps extends React.HTMLAttributes<HTMLDivElement> {
  surface?: PanelSurface
  radiusStep?: PanelRadius
  bordered?: boolean
  lifted?: boolean
  children?: React.ReactNode
}

export interface MetaListProps extends React.HTMLAttributes<HTMLDivElement> {
  rows: Array<{ label: React.ReactNode; value: React.ReactNode; valueColor?: string }>
}

export interface StatusTextProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone
  dot?: boolean
  wrap?: boolean
}

export type BookingRequestVariant = 'thread' | 'booky'

export interface BookingRequestReference {
  thumbUrl: string
  fullUrl: string
  note?: string
}

export interface BookingRequestCardProps {
  clientName: React.ReactNode
  status: string
  statusLabel?: React.ReactNode
  participantCount?: number
  consultationMethod?: string | null
  isConsultation?: boolean
  artistName?: React.ReactNode
  style?: React.ReactNode
  placement?: React.ReactNode
  requestedSlots?: readonly string[]
  bookedLabel?: React.ReactNode
  loading?: boolean
  writtenRequest?: React.ReactNode
  email?: string | null
  phone?: string | null
  referenceCode?: string | null
  sizeEstimate?: React.ReactNode
  budget?: React.ReactNode
  timeline?: React.ReactNode
  references?: readonly BookingRequestReference[]
  collectorNotes?: React.ReactNode
  staffNotes?: React.ReactNode
  onOpenImage?: (url: string, index: number) => void
  referenceView?: React.ReactNode
  variant?: BookingRequestVariant
  children?: React.ReactNode
}

export interface ApprovalSlot {
  date: string
  time: string
}

export type ApprovalDepositSource = 'artist_default' | 'booking' | 'session_type' | 'duration_rule' | 'consultation'

export interface ApprovalDefaults {
  deposit_amount: number
  deposit_source: ApprovalDepositSource
  duration_minutes: number
  stripe_ready: boolean
  can_self_onboard: boolean
  artist_name: string
}

export interface ApprovalRequest {
  scheduled_date: string
  scheduled_time: string
  duration_minutes?: number
  deposit_amount: number
  artist_message?: string
}

export interface ApprovalResult {
  scheduled_date: string
  scheduled_time: string
  deposit_amount: number
  deposit_link_sent: boolean
  email_queued: boolean
  /** The host has no way to send email yet. */
  email_off?: boolean
  deposit_url?: string | null
  /** Booking status after the approval: quoted while something is still due, else confirmed. */
  status?: string
}

export interface BookingApprovalCardProps {
  requireCollectorConfirmation?: boolean
  offered: readonly ApprovalSlot[]
  defaults: ApprovalDefaults | null
  loadError?: string | null
  initialSlot?: ApprovalSlot | null
  initialCustom?: boolean
  initialDuration?: number | null
  formatSlot: (date: string, time: string) => string
  collectorPrice: (amount: number) => number
  onApprove: (request: ApprovalRequest) => Promise<ApprovalResult>
  onApproved?: (result: ApprovalResult) => void
  onConnectStripe?: () => Promise<void>
  onMessage?: () => void
  messageLabel?: string
  /** No frame of its own, for phone page threads where the request card is the container. */
  bare?: boolean
  /** Show the deposit and note fields before a time is picked. */
  alwaysOpen?: boolean
  /** One-tap deposit amounts above the deposit field; 0 reads "No deposit". */
  depositPresets?: readonly number[]
  noteMultiline?: boolean
  /** The artist's open start times ("14:00") for a day typed under "Another time". */
  loadOpenTimes?: (date: string, durationMinutes?: number) => Promise<readonly string[]>
  /** One plain line on what the approve button will do with these exact values. */
  describeOutcome?: (request: ApprovalRequest) => string
}

export const TextField: React.ForwardRefExoticComponent<TextFieldProps & React.RefAttributes<HTMLInputElement>>
export const TextArea: React.ForwardRefExoticComponent<TextAreaProps & React.RefAttributes<HTMLTextAreaElement>>
export const Checkbox: React.ForwardRefExoticComponent<CheckboxProps & React.RefAttributes<HTMLInputElement>>
export const StatusText: React.ComponentType<StatusTextProps>
export const Avatar: React.ComponentType<AvatarProps>
export const Button: React.ComponentType<ButtonProps>
export const Chip: React.ForwardRefExoticComponent<ChipProps & React.RefAttributes<HTMLButtonElement>>
export const ChipGroup: React.ComponentType<ChipGroupProps>
export const ChatBubble: React.ComponentType<React.HTMLAttributes<HTMLDivElement> & {
  from: 'agent' | 'user'
  glyph?: React.ReactNode
  accent?: string
}>
export const IconButton: React.ComponentType<IconButtonProps>
export const PageTitle: React.ComponentType<PageTitleProps>
export const SectionLabel: React.ComponentType<SectionLabelProps>
export const SessionPass: React.ComponentType<SessionPassProps>
export const QuickTile: React.ComponentType<QuickTileProps>
export const AgentMark: React.ComponentType<AgentMarkProps>
export const TabBar: React.ComponentType<TabBarProps>
export const CardDeck: React.ComponentType<CardDeckProps>
export const DeckCard: React.ComponentType<DeckCardProps>
export const MenuDock: React.ComponentType<MenuDockProps>
export const HomeScreen: React.ComponentType<HomeScreenProps>
export const AccountMenu: React.ComponentType<AccountMenuProps>
export const PortalShell: React.ComponentType<PortalShellProps>
export const AgentChatSheet: React.ComponentType<AgentChatSheetProps>
export const AgentTools: React.ComponentType<AgentToolsProps>
export const ActionCard: React.ComponentType<ActionCardProps>
export const ReceiptBlock: React.ComponentType<ReceiptBlockProps>
export const Badge: React.ComponentType<BadgeProps>
export const ProductCard: React.ComponentType<ProductCardProps>
export const ProductGallery: React.ComponentType<ProductGalleryProps>
export const Panel: React.ForwardRefExoticComponent<PanelProps & React.RefAttributes<HTMLDivElement>>
export const MetaList: React.ComponentType<MetaListProps>
export const BookingRequestCard: React.ComponentType<BookingRequestCardProps>
export const BookingApprovalCard: React.ComponentType<BookingApprovalCardProps>

export const color: Record<string, string>
export const space: {
  readonly s0: string
  readonly s1: string
  readonly s2: string
  readonly s3: string
  readonly s4: string
  readonly s5: string
  readonly s6: string
  readonly s8: string
  readonly s10: string
  readonly s12: string
  readonly s16: string
  readonly s20: string
}

export const token: {
  readonly color: Record<string, string>
  readonly font: Record<string, string>
  readonly size: Record<string, string>
  readonly space: Record<string, string>
}

export interface ChipProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-pressed'> {
  selected?: boolean
  accent?: string
  children?: React.ReactNode
}
export declare const Chip: React.ForwardRefExoticComponent<ChipProps & React.RefAttributes<HTMLButtonElement>>
export interface ChipGroupProps extends React.HTMLAttributes<HTMLDivElement> {
  label?: React.ReactNode
  children?: React.ReactNode
}
export declare function ChipGroup(props: ChipGroupProps): React.JSX.Element

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone
  filled?: boolean
}
export declare function Badge(props: BadgeProps): React.JSX.Element

export type PanelSurface = 'raised' | 'flat' | 'well'
export type PanelRadius = 'md' | 'lg' | 'xl'
export interface PanelProps extends React.HTMLAttributes<HTMLDivElement> {
  surface?: PanelSurface
  radiusStep?: PanelRadius
  bordered?: boolean
  lifted?: boolean
  children?: React.ReactNode
}
export declare const Panel: React.ForwardRefExoticComponent<PanelProps & React.RefAttributes<HTMLDivElement>>

export interface MetaListProps extends React.HTMLAttributes<HTMLDivElement> {
  rows: Array<{ label: React.ReactNode; value: React.ReactNode; valueColor?: string }>
}
export declare function MetaList(props: MetaListProps): React.JSX.Element

// ── studio website (packages/ui/src/site) ──
export type SitePartKind =
  | 'hero' | 'story' | 'words' | 'artists' | 'gallery' | 'photo' | 'flash' | 'booking' | 'reviews' | 'faq' | 'visit'
export interface SiteItem { title: string; words: string }
export interface SitePart {
  id: string
  kind: SitePartKind
  title: string
  words: string
  button: string
  photo: string
  photos: string[]
  items: SiteItem[]
}
export interface SitePageData { slug: string; name: string; parts: SitePart[] }
export interface SiteLook {
  theme: 'ink' | 'sage' | 'plaster'
  accent: 'vermilion' | 'gold' | 'reed' | 'sky' | 'oxblood'
  letters: 'grotesk' | 'tallboy' | 'oswald' | 'poppins'
  corners: 'square' | 'soft' | 'round'
}
export interface SiteData { version: 1; look: SiteLook; pages: SitePageData[] }
export interface SiteShop {
  name: string
  tagline: string
  story: string[]
  address: string
  phone: string
  email: string
  hours: string[]
  links: Array<{ label: string; url: string }>
}
export interface SiteArtist { slug: string; name: string; detail?: string; photo?: string }
export interface SiteFlash { id: string; title: string; image: string; price?: string }
export interface SitePageProps {
  site: SiteData
  shop: SiteShop
  slug?: string
  artists: SiteArtist[]
  flash: SiteFlash[]
  editing?: { picked: string | null; onPick: (partId: string) => void }
  onNavigate?: (href: string, event: React.MouseEvent<HTMLAnchorElement>) => void
}
export declare function SitePage(props: SitePageProps): React.JSX.Element
export interface SiteBuilderProps {
  site: SiteData
  onChange: (site: SiteData) => void
  shop: SiteShop
  artists: SiteArtist[]
  flash: SiteFlash[]
  onUpload: (file: File) => Promise<string>
  onPublish: () => void
  onBack: () => void
  status: React.ReactNode
  publishing?: boolean
  canPublish: boolean
  gaps?: string[]
  liveHref?: string
  agent?: SiteAgent
}
export interface SiteAgentTurn {
  id: string
  from: 'you' | 'gala'
  text: string
  changes?: string[]
  undone?: boolean
  failed?: boolean
}
export interface SiteAgent {
  ready: boolean
  working: boolean
  turns: SiteAgentTurn[]
  onAsk: (message: string, about: { page: string; part: string | null; photos: string[] }) => void
  onUndo: (turnId: string) => void
}
export declare function carryChange(site: SiteData, from: SiteData, to: SiteData): SiteData
export declare function SiteBuilder(props: SiteBuilderProps): React.JSX.Element
export declare function startingSite(shop: SiteShop, photos?: { hero?: string; gallery?: string[] }): SiteData
export declare function siteGaps(site: SiteData, shop: SiteShop): string[]
export declare function pagePath(slug: string): string

export type MediaTileKind = 'photo' | 'video'
export const MediaIcon: React.ComponentType<{ name: MediaTileKind | 'camera'; size?: number }>
export interface MediaTileProps {
  kind: MediaTileKind
  src: string
  label: string
  onOpen: () => void
}
export const MediaTile: React.ComponentType<MediaTileProps>
export interface MediaGridProps extends React.HTMLAttributes<HTMLDivElement> {
  count: number
}
export const MediaGrid: React.ComponentType<MediaGridProps>
export interface ReplyCardLine {
  id: string
  mine: boolean
  from: React.ReactNode
  when?: React.ReactNode
  words?: React.ReactNode
  media?: React.ReactNode
}
export interface ReplyCardProps {
  name: string
  lines: readonly ReplyCardLine[] | null
  words: string
  onWords: (words: string) => void
  state: 'ready' | 'sending' | 'sent'
  onSend: () => void
  canSend: boolean
  problem?: React.ReactNode
  photoButton?: React.ReactNode
  photos?: React.ReactNode
  onOpen?: () => void
}
export const ReplyCard: React.ComponentType<ReplyCardProps>
export interface MediaTrayItem {
  id: number
  kind: MediaTileKind
  thumb?: string | null
  progress: number
  failed?: boolean
}
export interface MediaTrayProps {
  items: MediaTrayItem[]
  sending: boolean
  removable?: boolean
  onRemove: (id: number) => void
}
export const MediaTray: React.ComponentType<MediaTrayProps>
export interface MediaViewerProps {
  kind: MediaTileKind
  src: string
  label: string
  index: number
  count: number
  onIndex: (index: number) => void
  onClose: () => void
  saveLabel: string
  saving?: boolean
  onSave: () => void
  failedHref?: string
}
export const MediaViewer: React.ComponentType<MediaViewerProps>
