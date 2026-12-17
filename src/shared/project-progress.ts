export interface ProjectProgressWorkstream {
  id: string;
  title: string;
  percent: number | null;
  completion: string;
  status: string;
  details: string;
  nextStep: string;
}

export interface ProjectProgressModel {
  name: string;
  percent: number;
  completion: string;
  status: string;
  target: string;
  blocker: string;
}

export interface ProjectProgressChange {
  id: string;
  date: string;
  title: string;
  description: string;
  progressSnapshot: string[];
}

export interface ProjectProgressSnapshot {
  trackerVersion: string;
  updatedAt: string;
  totalPercent: null;
  totalMessage: string;
  scopeNote: string;
  workstreams: ProjectProgressWorkstream[];
  models: ProjectProgressModel[];
  changes: ProjectProgressChange[];
  openItems: string[];
}
