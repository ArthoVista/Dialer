export type TrendDirection = "up" | "down" | "flat";

export type KpiIconName =
  | "leads"
  | "calls"
  | "connected"
  | "followups";

export interface KpiMetric {
  id: string;
  label: string;
  value: string;
  change: string;
  changeLabel: string;
  direction: TrendDirection;
  icon: KpiIconName;
  tone?: "default" | "warning";
}

export interface CallingActivityPoint {
  date: string;
  label: string;
  total: number;
  connected: number;
  unsuccessful: number;
}

export type CallStatus =
  | "connected"
  | "no-answer"
  | "busy"
  | "failed"
  | "voicemail";

export interface RecentCall {
  id: string;
  clientName: string;
  phone: string;
  agent: string;
  status: CallStatus;
  duration: string;
  occurredAt: string;
}

export type AgentStatus = "available" | "on-call" | "paused" | "offline";

export interface AgentActivity {
  id: string;
  name: string;
  team: string;
  status: AgentStatus;
  callsHandled: number;
  connectedCalls: number;
}

export type FollowUpPriority = "high" | "medium" | "low";

export interface FollowUp {
  id: string;
  clientName: string;
  scheme: string;
  scheduledAt: string;
  agent: string;
  priority: FollowUpPriority;
}

export interface DashboardData {
  kpis: KpiMetric[];
  callingActivity: CallingActivityPoint[];
  recentCalls: RecentCall[];
  agentActivity: AgentActivity[];
  followUps: FollowUp[];
  generatedAt: string;
}
