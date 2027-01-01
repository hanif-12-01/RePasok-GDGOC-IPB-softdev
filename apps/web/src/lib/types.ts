// Tipe kontrak API v1 yang dipakai antarmuka web.

export interface ApiErrorPayload {
  code: string;
  message: string;
  trace_id: string;
}

export type Role = "DISTRIBUTOR" | "STORE";

export interface Me {
  user_id: string;
  role: Role;
  store_id: string | null;
  distributor_id: string;
  csrf_token: string;
}

export interface GoogleConfig {
  enabled: boolean;
  client_id: string | null;
}

export interface GoogleResult {
  status: "SIGNED_IN" | "PENDING";
  email: string;
  session: Me | null;
}

export interface GoogleAccount {
  id: string;
  email: string;
  full_name: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  store_id: string | null;
  created_at: string;
}

export interface StockItem {
  id: string;
  store_id: string;
  sku: string;
  available: number;
  capacity: number;
  daily_demand: number;
  unit: string;
  measured_at: string;
  revision: number;
  is_fresh: boolean;
}

export interface Slot {
  id: string;
  distributor_id?: string;
  route_id: string;
  service: string;
  eta_date: string;
  cutoff_at: string;
  cost_idr: number;
  revision: number;
}

/** Baris GET /slots; order_id null berarti slot masih kosong. */
export interface SlotListItem extends Slot {
  order_id: string | null;
}

export interface StoreItem {
  store_id: string;
}

export const ORDER_STATUSES =["ALLOCATED", "PAID", "LABELED", "LOADED"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export interface Order {
  id: string;
  store_id: string;
  sku: string;
  qty: number;
  unit: string;
  status: OrderStatus;
  revision: number;
  opt_in: boolean;
  earliest: string;
  latest: string;
  slot: Slot;
}

export interface ItemList<T> {
  items: T[];
}

export type AnalysisStatus =
  | "QUEUED"
  | "RUNNING"
  | "WAITING_INPUT"
  | "COMPLETED"
  | "CLOSED"
  | "INCOMPLETE"
  | "FAILED"
  | "CANCELLED";

export interface ToolLogEntry {
  seq: number;
  tool: string;
  result_code: string;
  occurred_at: string;
}

/** Batasan yang dipahami agen dari instruksi distributor; server yang menegakkannya. */
export interface AnalysisPlan {
  excluded_store_ids: string[];
  only_requested: boolean;
  only_store_ids: string[];
  not_allowed: string[];
}

export interface AnalysisStatusPayload {
  job_id: string;
  order_id: string;
  /** Terisi bila tugas ini bagian dari satu perintah untuk banyak pesanan. */
  batch_id: string | null;
  status: AnalysisStatus;
  stage?: string | null;
  tools: ToolLogEntry[];
  reason_code?: string | null;
  proposal_id?: string | null;
  proposal_state?: ProposalState | null;
  replacement_job_id: string | null;
  /** "MOCK" = model tiruan, bukan Gemini. */
  model_mode: string | null;
  pending_inputs: { store_id: string; reason_code: string }[];
  instruction: string | null;
  plan: AnalysisPlan | null;
}

export type BatchRisk = "AT_RISK" | "AT_RISK_IF_LATE" | "SAFE" | "DATA_UNUSABLE" | "UNCHECKED";

/** Hasil pindaian satu pesanan, tanpa jumlah stok. */
export interface BatchOrderFlag {
  order_id: string;
  store_id: string;
  risk: BatchRisk;
  blocker: string | null;
  /** Perkiraan tanggal barang habis; untuk AT_RISK_IF_LATE berlaku bila kiriman telat sehari. */
  runs_out_on: string | null;
  /** Berapa hari barangnya kurang dalam tujuh hari ini. */
  short_days: number | null;
  /** Perkiraan tanggal isi gudang mulai melebihi daya tampung; terpisah dari `risk`. */
  overfull_from: string | null;
  /** Banyaknya kiriman lain yang aman diajak bertukar. */
  safe_partner_count: number | null;
}

/** `GET /orders/risks`: hitungan server, tanpa memanggil model. */
export interface OrderRisks extends ItemList<BatchOrderFlag> {
  checked_at: string;
}

export interface BatchTask {
  seq: number;
  order_id: string;
  store_id: string;
  job_id: string;
  status: AnalysisStatus;
  reason_code: string | null;
  proposal_id: string | null;
  proposal_state: ProposalState | null;
  proposal_revision: number | null;
  partner_order_id: string | null;
  partner_store_id: string | null;
  pending_store_ids: string[];
}

export interface BatchStatusPayload {
  batch_id: string;
  instruction: string;
  /** Status penyusunan tugas; status tiap tugas ada di `tasks`. */
  status: AnalysisStatus;
  reason_code: string | null;
  created_at: string;
  active: boolean;
  model_mode: string | null;
  /** Jawaban agen untuk pertanyaan atau obrolan; null bila hasilnya berupa tugas. */
  reply: string | null;
  /** Penjelasan singkat agen yang menyertai tugas. */
  note: string | null;
  tools: ToolLogEntry[];
  plan: AnalysisPlan | null;
  orders: BatchOrderFlag[];
  tasks: BatchTask[];
}

export type ProposalState =
  | "DRAFT"
  | "PENDING"
  | "READY"
  | "COMMITTED"
  | "REJECTED"
  | "EXPIRED"
  | "STALE"
  | "DISCARDED";

export type DecisionChoice = "APPROVE" | "REJECT";

export interface ScheduleProposal {
  order_id: string;
  current_eta_date: string;
  proposed_eta_date: string;
}

export interface StoreProjection {
  late_days: number;
  total_shortage: number;
  peak_excess: number;
  ending_stock: number;
  safe: boolean;
  days: { date: string; stock: number; shortage: number; arrivals: number }[];
}

/** my_impact untuk toko: hanya data tokonya sendiri. */
export interface StoreImpact extends ScheduleProposal {
  sku: string;
  qty: number;
  unit: string;
  cost_change_idr: number;
  my_choice: DecisionChoice | null;
  projection: { baseline: StoreProjection[]; proposed: StoreProjection[] };
}

/** my_impact untuk distributor: tanpa angka stok. */
export interface DistributorImpact {
  orders: (ScheduleProposal & { store_id: string; decision: DecisionChoice | null })[];
  job_id: string;
  swap_class: string;
  reason_code: string | null;
  cost_change_idr: number;
}

export interface ProposalSummary<Impact = StoreImpact | DistributorImpact> {
  proposal_id: string;
  revision: number;
  state: ProposalState;
  expires_at: string | null;
  my_impact: Impact;
}

export interface ProposalListItem extends ProposalSummary {
  published_at: string | null;
}

export interface ProposalDecisionResult {
  proposal_id: string;
  revision: number;
  state: ProposalState;
  my_choice: DecisionChoice;
}

export interface ProposalCommitResult {
  proposal_id: string;
  revision: number;
  state: ProposalState;
  assignments: { order_id: string; slot_id: string; eta_date: string }[];
}

export interface ProposalHistoryEvent {
  occurred_at: string;
  action: string;
  actor_role: Role | "SYSTEM";
  store_id: string | null;
  choice: DecisionChoice | null;
  reason_code: string | null;
  changes: { order_id: string; from_eta_date: string; to_eta_date: string }[];
}

export interface ProposalHistory {
  proposal_id: string;
  state: ProposalState;
  events: ProposalHistoryEvent[];
}
