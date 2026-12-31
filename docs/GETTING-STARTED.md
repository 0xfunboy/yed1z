# First session

[Documentation](README.md) · [Build and launch](../README.md#build-and-test) · [Access controls](ACCESS-CONTROLS.md)

## 1. Establish a private trial

Build from a clean checkout and run the [local launch sequence](../README.md#start-a-private-instance). Use a dedicated test identity. Keep the state directory outside the repository. It contains credentials and project state.

Check the server from the same host in a second terminal.

```sh
curl --fail --silent --show-error http://127.0.0.1:8081/health
```

Record the build identity. Compare the returned artifact digest with `dist/build.json` in your build directory. If they differ, check which process owns the listener. Stop before changing any data.

## 2. Connect one model

Open Control Room and sign in. The empty example gives you a place to configure providers and targets. It includes no model service. Choose a provider you control. Configure one account, verify its connection and confirm the model is visible to the trial user. In a conversation, select that model explicitly and ask a short question that requires no file access.

Watch the activity view. A model can be listed while its account is waiting for capacity. If the route is unavailable, check account authorization, queue status and the requested model capabilities. Leave disconnected accounts disconnected unless their owner authorizes a new sign-in.

## 3. Connect one project

Choose a server and register an authorized execution target with a disposable project folder. For SSH, verify the host identity independently. Grant only the actions needed for the pilot. Open the chat folder and ask the model to list a known test file, then open the recorded tool result. Confirm the machine and path match the intended checkout.

In VS Code, open the repository first. With an SSH window, confirm the remote in the status bar. Use the [extension instructions](../vscode/README.md) and compare the selected folder with the web client before executing a command.

## 4. Review one change

Follow [the pilot](EVALUATION.md). Inspect the file diff and command output independently. If a command ended with an unknown outcome, inspect the target before retrying. Changing models does not prove that a previous tool call failed.

## 5. Decide what to keep

Stop the trial server cleanly. The quick start uses temporary directories that the operating system may remove. Before relying on the service, choose a protected persistent directory, plan backups of state and keys, prove a restore in isolation and configure HTTPS and device recovery. Restart against the same state and verify that the project and conversation remain available. Never initialize over an existing production state directory.

| Symptom | First check |
| --- | --- |
| No models | Provider registration, account status and model visibility |
| Chat works, files do not | Runner availability, project binding and folder grants |
| A tool is waiting | Required approval, resource lease or active job |
| Browser works, extension sign-in fails | Endpoint, personal credential and browser-only account policy |
| An asset preview works but export fails | Worker configuration, tool availability and the selected revision |
