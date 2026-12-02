(function() {
  let copyStyle;
  let copySettingChanged = false;

  function copySelection(event) {
    // Let Firefox copy selections from form fields using its native behavior.
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
      return;
    }

    const text = window.getSelection()?.toString();
    if (!text || !event.clipboardData) return;

    event.clipboardData.setData('text/plain', text);
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function setCopyEnabled(enabled) {
    if (enabled) {
      if (!copyStyle) {
        copyStyle = document.createElement('style');
        copyStyle.textContent = '* { user-select: text !important; }';
      }
      if (!copyStyle.isConnected) {
        (document.head || document.documentElement).appendChild(copyStyle);
      }
      document.addEventListener('copy', copySelection, true);
    } else {
      copyStyle?.remove();
      document.removeEventListener('copy', copySelection, true);
    }
  }

  function setEditingEnabled(enabled) {
    if (!document.body) {
      return {status: 'error', message: 'The page is still loading.'};
    }

    try {
      document.body.contentEditable = enabled ? 'true' : 'false';
      document.designMode = enabled ? 'on' : 'off';
      return {status: 'ok', message: enabled ? 'Editing enabled' : 'Editing disabled'};
    } catch (error) {
      return {status: 'error', message: String(error)};
    }
  }

  // This runs in the page so it can access the page's Ace instance.
  function pasteIntoAce(inputText, requestId) {
    function reply(status, message) {
      window.postMessage({aceEditorRequestId: requestId, status, message}, '*');
    }

    try {
      const element = document.querySelector('.ace_editor.ace_dark') ||
        document.querySelector('.ace_editor');
      if (!element) {
        reply('no_editor', 'No Ace editor found on this page.');
        return;
      }
      if (typeof window.ace?.edit !== 'function') {
        reply('no_ace', 'The Ace library is unavailable on this page.');
        return;
      }

      const editor = window.ace.edit(element);
      if (editor.getReadOnly()) {
        reply('read_only', 'This Ace editor is read-only.');
        return;
      }

      editor.setValue(inputText, 1);
      reply('ok', 'Inserted into Ace editor.');
    } catch (error) {
      reply('error', String(error));
    }
  }

  function runAceInsertion(inputText, sendResponse) {
    const requestId = crypto.getRandomValues(new Uint32Array(4)).join('-');
    const script = document.createElement('script');
    script.textContent = `(${pasteIntoAce})(${JSON.stringify(inputText)}, ${JSON.stringify(requestId)});`;

    function finish(result) {
      clearTimeout(timeout);
      window.removeEventListener('message', onMessage);
      script.remove();
      sendResponse(result);
    }

    function onMessage(event) {
      const result = event.data;
      if (event.source === window && result?.aceEditorRequestId === requestId) {
        finish({status: result.status, message: result.message});
      }
    }

    const timeout = setTimeout(() => {
      finish({
        status: 'timeout',
        message: 'Could not reach Ace. Page security settings may block the paste script.'
      });
    }, 2000);
    window.addEventListener('message', onMessage);

    try {
      document.documentElement.appendChild(script);
    } catch (error) {
      finish({status: 'error', message: String(error)});
    }
  }

  function applyStoredSettings() {
    browser.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'sync' || !changes.enableCopy) return;
      copySettingChanged = true;
      setCopyEnabled(changes.enableCopy.newValue !== false);
    });

    browser.storage.sync.get({enableCopy: true, enableEdit: false}).then(settings => {
      if (!copySettingChanged) setCopyEnabled(settings.enableCopy);
      if (settings.enableEdit) setEditingEnabled(true);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', applyStoredSettings, {once: true});
  } else {
    applyStoredSettings();
  }

  browser.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request?.type === 'enable_edit') {
      sendResponse(setEditingEnabled(Boolean(request.enabled)));
    } else if (request?.type === 'run_ace') {
      runAceInsertion(String(request.inputText ?? ''), sendResponse);
      return true;
    }
  });
})();
