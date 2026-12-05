// Opens the settings page from the toolbar icon or from the panel's Settings button.
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

chrome.runtime.onMessage.addListener((message) => {
  if (message && message.type === "open-options") chrome.runtime.openOptionsPage();
});
