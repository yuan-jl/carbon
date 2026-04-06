import React from 'react';
import styles from './BackButton.module.css';

interface BackButtonProps {
  onClick: () => void;
}

/** 返回箭头图标 - 与 Group 2090051416.svg 一致 */
const BackArrowIcon = () => (
  <svg width="20" height="19" viewBox="0 0 20 19" fill="none" xmlns="http://www.w3.org/2000/svg" className={styles.backIcon}>
    <path d="M1.08301 17.75H12.083C15.949 17.75 19.083 14.616 19.083 10.75C19.083 6.88401 15.949 3.75 12.083 3.75H1.08301" stroke="currentColor" strokeOpacity="0.85" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M4.08301 0.75L1.14967 2.95C0.616341 3.35 0.616341 4.15 1.14967 4.55L4.08301 6.75" stroke="currentColor" strokeOpacity="0.85" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

const BackButton: React.FC<BackButtonProps> = ({ onClick }) => {
  return (
    <button className={styles.backButton} onClick={onClick} type="button">
      <BackArrowIcon />
    </button>
  );
};

export default BackButton;
