/**
 * 文件类型图标组件
 * 根据文件扩展名从 public/file_icons 加载对应图标（type=EXT.svg），无匹配时使用 type=DEFAULT.svg
 */
import { useState, useEffect } from 'react';
import FolderIcon from './FolderIcon';
import { publicPath } from '@/utils/publicPath';

/** file_icons 目录下已有的扩展名（小写），对应 type=XXX.svg */
const FILE_ICON_EXTENSIONS = new Set([
  '3g2', '3ga', '3gp', '7z', 'aa', 'acc', 'adn', 'aep', 'ai', 'aif', 'aifc', 'aiff', 'ait', 'amr', 'ani', 'apk', 'app',
  'asax', 'asc', 'ascx', 'asf', 'ash', 'ashx', 'asmx', 'asp', 'aspx', 'asx', 'au', 'aup', 'avi', 'axd', 'aze', 'bak',
  'bash', 'bat', 'bin', 'blank', 'bmp', 'bpg', 'browser', 'bz2', 'c', 'cab', 'caf', 'cal', 'cd', 'cdr', 'cer', 'css',
  'csv', 'dll', 'dmg', 'doc', 'docx', 'dwg', 'emf', 'eps', 'exe', 'fig', 'fla', 'flac', 'flv', 'fm', 'gif', 'hlp',
  'html', 'id', 'idml', 'img', 'indd', 'inx', 'iso', 'java', 'jpeg', 'jpg', 'js', 'json', 'm3u', 'm4a', 'mdb', 'midi',
  'mkv', 'mov', 'mp3', 'mp4', 'mpa', 'mpeg', 'odt', 'ogg', 'otf', 'pcm', 'pdf', 'php', 'pkg', 'pls', 'png', 'ppt',
  'pptx', 'ps', 'psd', 'pub', 'rar', 'rav', 'rss', 'rtf', 'sql', 'svg', 'swf', 'tar', 'tiff', 'ttf', 'txt', 'vob',
  'wav', 'wma', 'wmf', 'wmv', 'xd', 'xls', 'xlsx', 'xml', 'zip',
  // 文档/代码补充
  'md',
]);

const DEFAULT_ICON = 'type=DEFAULT.svg';

function getFileIconSrc(extension: string): string {
  const ext = (extension || '').toLowerCase().replace(/^\./, '');
  if (!ext) return publicPath(`file_icons/${DEFAULT_ICON}`);
  const fileName = FILE_ICON_EXTENSIONS.has(ext)
    ? `type=${ext.toUpperCase()}.svg`
    : DEFAULT_ICON;
  return publicPath(`file_icons/${fileName}`);
}

interface FileTypeIconProps {
  extension: string;
  isDir: boolean;
  name: string;
}

const FileTypeIcon = ({ extension, isDir }: FileTypeIconProps) => {
  const [fallbackSrc, setFallbackSrc] = useState<string | null>(null);
  useEffect(() => {
    setFallbackSrc(null);
  }, [extension]);

  if (isDir) {
    return <FolderIcon />;
  }

  const src = fallbackSrc ?? getFileIconSrc(extension);
  const handleError = () => {
    setFallbackSrc(publicPath(`file_icons/${DEFAULT_ICON}`));
  };

  return (
    <div className="h-[40px] relative shrink-0 w-[30px] z-[1] flex items-center justify-center overflow-hidden" data-name="FileTypeIcon">
      <img
        alt=""
        className="block max-w-none max-h-full w-full h-full object-contain"
        src={src}
        onError={handleError}
      />
    </div>
  );
};

export default FileTypeIcon;
