import { useEffect, useRef } from 'react';
import { Dropdown } from 'antd';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import style from './style.module.scss';

const TOKEN = /\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g;

const labelOf = (variables, name) => variables.find(item => item.name === name)?.label || name;

const serialize = root => {
  let text = '';
  root.childNodes.forEach(node => {
    if (node.nodeType === Node.TEXT_NODE) {
      text += node.textContent;
      return;
    }
    if (node.nodeType === Node.ELEMENT_NODE && node.dataset.var) {
      text += `{{ ${node.dataset.var} }}`;
    }
  });
  return text.replace(/\u00a0/g, ' ');
};

const paint = (root, value, variables) => {
  root.replaceChildren();
  const source = String(value || '');
  let last = 0;
  source.replace(TOKEN, (match, name, index) => {
    if (index > last) {
      root.append(source.slice(last, index));
    }
    const chip = document.createElement('span');
    chip.className = style.mailSubjectVar;
    chip.dataset.var = name;
    chip.contentEditable = 'false';
    chip.textContent = labelOf(variables, name);
    root.append(chip);
    last = index + match.length;
    return match;
  });
  if (last < source.length) {
    root.append(source.slice(last));
  }
};

const insertChip = (root, name, label) => {
  const chip = document.createElement('span');
  chip.className = style.mailSubjectVar;
  chip.dataset.var = name;
  chip.contentEditable = 'false';
  chip.textContent = label;
  const selection = window.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
  if (range && root.contains(range.commonAncestorContainer)) {
    range.deleteContents();
    range.insertNode(chip);
    range.setStartAfter(chip);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
    return;
  }
  root.append(chip);
};

const MailSubjectField = ({ value, onChange, onBlur, variables = [], disabled }) => {
  const { formatMessage } = useIntl();
  const ref = useRef(null);
  const composing = useRef(false);

  useEffect(() => {
    const root = ref.current;
    if (!root || composing.current || serialize(root) === String(value || '')) {
      return;
    }
    paint(root, value, variables);
  }, [value, variables]);

  const emit = () => {
    const root = ref.current;
    if (!root) {
      return;
    }
    onChange?.(serialize(root));
  };

  return (
    <div className={style.mailSubject}>
      <div
        ref={ref}
        className={style.mailSubjectInput}
        contentEditable={!disabled}
        role="textbox"
        aria-label={formatMessage({ id: 'mailSubject' })}
        aria-multiline="false"
        suppressContentEditableWarning
        onInput={() => {
          if (!composing.current) {
            emit();
          }
        }}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={() => {
          composing.current = false;
          emit();
        }}
        onBlur={onBlur}
        onKeyDown={event => {
          if (event.key === 'Enter') {
            event.preventDefault();
          }
        }}
        onPaste={event => {
          event.preventDefault();
          const text = String(event.clipboardData?.getData('text/plain') || '').replace(/\s+/g, ' ');
          document.execCommand('insertText', false, text);
        }}
      />
      {disabled ? null : (
        <Dropdown
          trigger={['click']}
          menu={{
            items: variables.map(item => ({ key: item.name, label: item.label })),
            onClick: ({ key }) => {
              const root = ref.current;
              if (!root) {
                return;
              }
              root.focus();
              insertChip(root, key, labelOf(variables, key));
              emit();
            }
          }}
        >
          <button type="button" className={style.mailSubjectInsert} onMouseDown={event => event.preventDefault()}>
            {formatMessage({ id: 'mailInsertVariable' })}
          </button>
        </Dropdown>
      )}
    </div>
  );
};

const MailSubject = createWithRemoteLoader({
  modules: ['components-core:FormInfo@hooks']
})(({ remoteModules, ...props }) => {
  const [hooks] = remoteModules;
  const render = hooks.useDecorator(props);
  return render(MailSubjectField);
});

export default MailSubject;
