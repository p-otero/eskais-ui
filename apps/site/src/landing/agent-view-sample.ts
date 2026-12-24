export const agentCode = `import { createAgent } from "@ui-sdk/react/agent"

const agent = createAgent({
  allow: (step) => !step.confirm || askPerson(step.confirm),
})

const ref = "Proposal decisions"
await agent.act({
  steps: [{ ref, action: "approveProposal", args: ["T-011"] }],
})`
