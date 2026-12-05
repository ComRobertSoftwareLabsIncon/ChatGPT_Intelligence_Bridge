# iPhone Shortcut Setup

This guide creates the single default CIB Shortcut directly on the iPhone. No server, account, API key, or payment setup is required.

## Before starting

- Use the iPhone's built-in **Shortcuts** app.
- Confirm Apple Intelligence is enabled and the **Use Model** action offers an on-device model.
- If the on-device choice is missing, stop here. Do not choose a cloud or extension model as a substitute.

## Create the Shortcut

1. Open **Shortcuts** and tap **+**.
2. Name the Shortcut **ChatGPT Intelligence Bridge**.
3. Add **Dictate Text**. This captures the spoken request.
4. Add **Use Model**.
   - Choose the explicitly on-device model option.
   - Set its input/prompt to the output of **Dictate Text**.
   - Include these instructions before the dictated request:

   ```text
   You are the privacy-first, on-device assistant in ChatGPT Intelligence Bridge.
   Answer using only information available to you locally.
   Do not claim to have live web access or remote capabilities.
   If the request cannot genuinely be completed locally, output exactly:
   NEED_CLOUD
   Do not add an answer after that marker.
   Otherwise, answer clearly and concisely.
   ```

   Insert the Dictate Text result using the Shortcuts variable picker after the instructions.
5. Add an **If** action and set its condition to check whether the **Use Model** result begins with `NEED_CLOUD`.
6. In the **If** branch, add **Speak Text** with:
   `Não consigo concluir essa solicitação apenas com o processamento local. Nenhum serviço externo foi chamado.`
7. In **Otherwise**, add **Speak Text** and select the **Use Model** result as its input.
8. Tap **Done**.

## Test

Run the Shortcut once with a simple request such as: "Explique em uma frase o que é inteligência artificial."

Expected result: the on-device model generates an answer and the iPhone speaks it. The default flow contains no **Get Contents of URL**, web request, API key, or server call.

Then invoke it by saying: **"Siri, ChatGPT Intelligence Bridge."**

## Important boundaries

- The Shortcut manifest in this repository is documentation, not an importable `.shortcut` file.
- Do not add **Get Contents of URL** to this default Shortcut.
- Do not select a cloud or extension model if the requirement is local-only processing.
- If the on-device model is unavailable or the action behaves differently on this iOS release, stop and report the exact options shown. Do not guess or enable a paid fallback.
- Siri invocation and microphone permissions are controlled by iOS.
