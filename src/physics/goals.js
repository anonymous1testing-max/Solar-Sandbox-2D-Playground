// Solar Sandbox 2D — challenge goal tracking.
// Copyright (c) 2026 WPCons-fan. All rights reserved.

export function inZone(p, z) {
  return p.x >= z.x0 && p.x <= z.x1 && p.y >= z.y0 && p.y <= z.y1;
}

export class GoalTracker {
  constructor(challenge) {
    this.challenge = challenge;
    this.goal = challenge?.goal || null;
    this.status = 'running'; // running | success | failed
    this.holdTime = 0;
    this.message = this.goal?.label || '';
    this.completedAt = null;
  }

  /** Is the subject currently inside the goal zone? */
  subjectInZone(sim) {
    const g = this.goal;
    if (g.subject === 'contraption') {
      return sim.alivePartPositions().some((p) => inZone(p, g.zone));
    }
    if (g.subject.startsWith('object:')) {
      const pos = sim.objectPosition(g.subject.slice(7));
      return !!pos && !pos.lost && inZone(pos, g.zone);
    }
    return false;
  }

  update(sim, dt) {
    if (!this.goal || this.status !== 'running') return this.status;
    const g = this.goal;
    if (g.subject.startsWith('object:') && g.failBelow !== undefined) {
      const pos = sim.objectPosition(g.subject.slice(7));
      if (!pos || pos.lost || pos.y < g.failBelow) {
        this.status = 'failed';
        this.message = 'Oh no, it fell!';
        return this.status;
      }
    }
    if (this.subjectInZone(sim)) {
      this.holdTime += dt;
      if (this.holdTime >= (g.hold || 0)) {
        this.status = 'success';
        this.completedAt = sim.time;
        this.message = 'Challenge complete!';
      }
    } else {
      this.holdTime = 0;
    }
    if (g.timeLimit && sim.time > g.timeLimit && this.status === 'running') {
      this.status = 'failed';
      this.message = 'Out of time';
    }
    return this.status;
  }

  /** 0..1 progress of the hold timer, for the HUD. */
  progress() {
    if (!this.goal) return 0;
    if (this.status === 'success') return 1;
    return Math.min(1, this.holdTime / Math.max(0.001, this.goal.hold || 0.001));
  }
}
