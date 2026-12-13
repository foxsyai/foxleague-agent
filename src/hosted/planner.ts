// The planner of a team FoxLeague hosts: the strategist with FoxLeague's fixed model, effort and room
// (constants.ts), the agent edition of the system block, and the cache always kept (every hosted team reads the same
// bytes). It offers no picker: nothing a player sets reaches the model, the effort or the room
// (test/hosted/A2-fixed.test.ts).

import { Strategist, roomFor, type HostedChatAnswer, type PlanOutcome, type Plan } from '../strategist/strategist.ts'
import { HOSTED } from './constants.ts'

/** The strategist's plan room at the fixed effort, checked against the constant when the module loads. */
const PLAN_ROOM = roomFor(HOSTED.effort, 16_000, HOSTED.model)
if (PLAN_ROOM !== HOSTED.roomTokens) throw new Error(`the strategist's room at ${HOSTED.effort} is ${PLAN_ROOM}, not ${HOSTED.roomTokens}`)

export class HostedPlanner {
  private readonly strategist: Strategist

  constructor(apiKey: string) {
    this.strategist = new Strategist(apiKey, HOSTED.model, HOSTED.effort, () => true, { hosted: true })
  }

  /** One plan from a rendered request. Refuses to ask when the strategist no longer has the fixed model and effort. */
  async planFromRequest(request: string, cancel?: AbortSignal): Promise<{ plan: Plan; outcome: PlanOutcome }> {
    if (this.strategist.model !== HOSTED.model || this.strategist.effort !== HOSTED.effort) {
      throw new Error(`the hosted model or effort changed (${this.strategist.model} at ${this.strategist.effort}): nothing asked`)
    }
    return this.strategist.planFromRequest(request, cancel, HOSTED.effort)
  }

  /** One chat answer from a rendered request (src/hosted/chat.ts), with the same fixed model and effort as a plan. */
  async chatFromRequest(request: string, cancel?: AbortSignal): Promise<HostedChatAnswer> {
    if (this.strategist.model !== HOSTED.model || this.strategist.effort !== HOSTED.effort) {
      throw new Error(`the hosted model or effort changed (${this.strategist.model} at ${this.strategist.effort}): nothing asked`)
    }
    return this.strategist.chatFromRequest(request, cancel)
  }
}
