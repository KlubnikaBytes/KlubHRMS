import React from 'react';

export default function KlubnikaLogo({ size = 44 }) {
  const innerPadding = Math.max(3, Math.round(size * 0.1));
  return (
    <div
      className="kb-logo-badge"
      style={{
        width: size,
        height: size,
        padding: innerPadding,
      }}
    >
      <img
        src="/klubnika-logo.png"
        alt="Klubnika Bytes Logo"
        style={{
          width: '100%',
          height: '100%',
          display: 'block',
          objectFit: 'contain',
        }}
      />
    </div>
  );
}
