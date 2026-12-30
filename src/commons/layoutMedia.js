import style from './layoutMedia.module.scss';

/**
 * SystemLayout 新版 logo / avatar 走 JSX 槽位，不再传 { id }。
 * OSS 文件 id 用远程 components-core:Image / Image.Avatar 解析。
 */

export const toFileId = value => {
  if (value == null || value === '') {
    return null;
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const text = String(value);
    return text === '[object Object]' ? null : text;
  }
  if (typeof value === 'object') {
    const id = value.id ?? value.fileId;
    return id != null && id !== '' ? String(id) : null;
  }
  return null;
};

/** 租户 logo：有文件 id 时渲染 Image；无 id 返回 undefined（走 layout 默认） */
export const layoutLogo = (Image, logo) => {
  const id = toFileId(logo);
  if (!id) {
    return undefined;
  }
  return <Image id={id} alt="" />;
};

/** 用户头像：始终渲染 Image.Avatar（无 id 时用默认占位） */
export const layoutAvatar = (Image, avatar, { size = 40, gender } = {}) => {
  const id = toFileId(avatar);
  const props = { size, shape: 'circle' };
  if (gender) {
    props.gender = gender;
  }
  if (id) {
    props.id = id;
  }
  // Image.Avatar 外层是直角方框，照片要靠这层收成圆。
  return (
    <span className={style.avatar} style={{ width: size, height: size }}>
      <Image.Avatar {...props} />
    </span>
  );
};
