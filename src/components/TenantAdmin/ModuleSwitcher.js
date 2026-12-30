import { useState } from 'react';
import { Dropdown } from 'antd';
import { CheckOutlined, DownOutlined } from '@ant-design/icons';
import classnames from 'classnames';
import style from './moduleSwitcher.module.scss';

const ModuleIcon = ({ item }) => (item.icon ? <span className={classnames(style.moduleIcon, style[`tone-${item.tone}`])}>{item.icon}</span> : null);

/**
 * 侧栏 Header：点击当前模块名展开下拉面板，切换三大业务模块。
 */
const ModuleSwitcher = ({ menuOpen = true, modules = [], activeKey, onChange, currentHint, switchCaption }) => {
  const [open, setOpen] = useState(false);
  const active = modules.find(item => item.key === activeKey) || modules[0];
  if (!modules.length || !active) {
    return null;
  }

  const panel = (
    <div className={style.panel} role="listbox" aria-label="modules">
      {switchCaption ? <div className={style.panelCaption}>{switchCaption}</div> : null}
      {modules.map(item => {
        const selected = item.key === active.key;
        return (
          <button
            key={item.key}
            type="button"
            role="option"
            aria-selected={selected}
            disabled={item.disabled}
            className={classnames(style.option, selected && style.selected, item.disabled && style.disabled)}
            onClick={() => {
              if (item.disabled || selected) {
                setOpen(false);
                return;
              }
              onChange?.(item.key);
              setOpen(false);
            }}
          >
            <ModuleIcon item={item} />
            <span className={style.optionMain}>
              <span className={style.optionTitle}>{item.label}</span>
              {item.description ? <span className={style.optionDesc}>{item.description}</span> : null}
            </span>
            {selected ? <CheckOutlined className={style.check} /> : <span className={style.checkSlot} />}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className={classnames(style.root, !menuOpen && style.collapsed, open && style.open)}>
      <Dropdown open={open} onOpenChange={setOpen} popupRender={() => panel} trigger={['click']} placement="bottomLeft" classNames={{ root: style.overlay }} getPopupContainer={() => document.body}>
        <button type="button" className={style.trigger} aria-haspopup="listbox" aria-expanded={open} title={active.label}>
          <ModuleIcon item={active} />
          {menuOpen ? (
            <>
              <span className={style.triggerText}>
                {currentHint ? <span className={style.triggerHint}>{currentHint}</span> : null}
                <span className={style.triggerLabel}>{active.label}</span>
              </span>
              <DownOutlined className={style.triggerArrow} />
            </>
          ) : (
            <DownOutlined className={style.collapsedCaret} />
          )}
        </button>
      </Dropdown>
    </div>
  );
};

export default ModuleSwitcher;
