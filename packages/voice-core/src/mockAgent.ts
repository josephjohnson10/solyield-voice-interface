import type { AgentAdapter } from './types.js';
import scenariosData from '../../../data/mock_agent/scenarios.json' with { type: 'json' };

export interface MockScenarioTurn {
  user_example: string;
  response: string;
}

export interface MockScenario {
  id: string;
  domain: string;
  turns: MockScenarioTurn[];
}

export const MOCK_SCENARIOS: MockScenario[] = scenariosData as MockScenario[];

interface SessionState {
  scenarioId: string;
  turnCount: number;
}

/**
 * Deterministic local two-turn MockAgentAdapter for offline demonstration.
 * Uses provided scenarios from data/mock_agent/scenarios.json without any network or LLM.
 */
export class LocalMockAgent implements AgentAdapter {
  private sessions = new Map<string, SessionState>();
  private scenarios: MockScenario[];

  constructor(scenarios: MockScenario[] = MOCK_SCENARIOS) {
    this.scenarios = scenarios;
  }

  private pickScenario(message: string, explicitScenarioId?: string): MockScenario {
    if (explicitScenarioId) {
      const found = this.scenarios.find((s) => s.id === explicitScenarioId);
      if (found) return found;
    }

    const lower = message.toLowerCase();
    if (/battery|soc|charge|bess|grid\s*meter|kw\b/.test(lower)) {
      return this.scenarios.find((s) => s.id === 'M03') ?? this.scenarios[0];
    }
    if (/alarm|fault|restart|inverter\s*three|inverter\s*3|039/.test(lower)) {
      return this.scenarios.find((s) => s.id === 'M02') ?? this.scenarios[0];
    }
    if (/generation|yesterday|expected|kwh|pv/.test(lower)) {
      return this.scenarios.find((s) => s.id === 'M01') ?? this.scenarios[0];
    }
    return this.scenarios[0];
  }

  async sendMessage(input: {
    sessionId: string;
    message: string;
    scenarioId?: string;
  }): Promise<{
    response: string;
    sessionId: string;
    turnIndex: number;
    scenarioId: string;
  }> {
    const trimmed = input.message.trim();
    if (!trimmed) {
      throw new Error('Cannot send an empty transcript to the local mock agent.');
    }

    const existing = this.sessions.get(input.sessionId);
    const scenario =
      existing && (!input.scenarioId || input.scenarioId === existing.scenarioId)
        ? (this.scenarios.find((s) => s.id === existing.scenarioId) ??
          this.pickScenario(trimmed, input.scenarioId))
        : this.pickScenario(trimmed, input.scenarioId);

    const turnIndex = existing && existing.scenarioId === scenario.id ? existing.turnCount : 0;

    let responseText: string;
    if (turnIndex < scenario.turns.length) {
      responseText = scenario.turns[turnIndex].response;
    } else {
      // Follow-up beyond the 2 scripted turns stays deterministic and faithful
      const lastTurn = scenario.turns[scenario.turns.length - 1];
      responseText = `Session ${scenario.id} summary recorded (${turnIndex + 1} turns). ${lastTurn.response}`;
    }

    this.sessions.set(input.sessionId, {
      scenarioId: scenario.id,
      turnCount: turnIndex + 1,
    });

    return {
      response: responseText,
      sessionId: input.sessionId,
      turnIndex: turnIndex + 1,
      scenarioId: scenario.id,
    };
  }

  resetSession(sessionId: string): void {
    this.sessions.delete(sessionId);
  }
}
