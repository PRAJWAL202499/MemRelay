const copyButton = document.querySelector("#copy-summary");
const copyStatus = document.querySelector("#copy-status");
const summary = JSON.parse(document.querySelector("#summary-data").textContent);

copyButton.hidden = false;
copyButton.addEventListener("click", async () => {
    try {
        await navigator.clipboard.writeText(summary);
        copyStatus.textContent = "Summary copied.";
    } catch {
        copyStatus.textContent = "Could not copy automatically. Select the text or use a download link.";
    }
});
