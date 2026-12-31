# A practical YED1Z evaluation

[Product overview](../README.md) · [First session](GETTING-STARTED.md) · [Access decisions](ACCESS-CONTROLS.md)

Choose a task your team already knows how to complete. Write down its acceptance test and how long a comparable review normally takes. Use synthetic data, an isolated project, an account with limited permissions and approved model routes. Agree on a spending limit before enabling an external provider.

## Engineering pilot

Use a small repository with a reproducible failing test. Give the first model a read-only task.

> Identify the smallest test that demonstrates the failure. Point to the relevant files and explain the expected behavior. Wait for approval before changing anything.

Check the tool output, the host and the folder. Then authorize the specific edit and test.

> Make the smallest change that addresses that failure. Run the focused test, show the diff and report any uncertainty. Leave the commit to me.

Switch to a second authorized model in the same conversation. Ask it to find a counterexample and identify any unverified claim. Confirm it can locate the earlier evidence. Verify the actual checkout before committing.

**Pass condition** — A reviewer can reproduce the initial failure, inspect a focused diff and verify a passing result on the correct machine. Every consequential action has an identifiable owner and outcome.

## Creative pilot

Choose an original or licensed asset that can be shared within the trial. Open Studio in a private conversation with the authorized worker available. Record the input, selected tools and revision. Create a second version with one visible change. Compare both previews and export the selected revision.

For a film team, check the [shot timeline](STUDIO-SHOTS.md) and selected frames. For game development, verify the [3D asset](STUDIO-3D.md) and inspect the [Unreal source package](UNREAL-BUILD.md). Record native import, packaging, gameplay and rendering independently. Keep each step pending until a compatible workstation has produced evidence.

**Pass condition** — Someone else can identify the selected revision and reproduce the export. A second test account cannot retrieve the private artifact without authorization.

## Decide whether to proceed

| Measure | Record for each trial |
| --- | --- |
| Review time | Elapsed time from assignment to a human decision, including queue and retry time |
| Handoffs | Number of times a person had to copy context, move files or reconstruct a command |
| Quality | Acceptance checks passed, failed or still untested |
| Model use | Provider, route and reported usage. Mark missing data as unknown |
| Operational fit | Required hardware, model rights, worker isolation and recovery time |

Compare equivalent tasks. A fast model response alone cannot establish the cost of a finished deliverable. Document unresolved gaps, agree on ownership and review the [license](../LICENSE.md) before adopting the software commercially.
