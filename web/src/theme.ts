// Giao diện antd (v4.0) – màu, cỡ, bo góc khai một nơi. Phần còn lại ở index.css (cùng bộ màu).
import type { ThemeConfig } from 'antd'

export const theme: ThemeConfig = {
  token: {
    colorPrimary: '#2a6d38', colorLink: '#1f5a2c', colorLinkHover: '#143d1d', colorInfo: '#2f4a6b', colorInfoBg: '#e9edf3', colorInfoBorder: '#d3dbe6', colorWarningBg: '#fdf6e8', colorWarningBorder: '#f0dcb4',
    // Ô khóa khi xem phiếu: vẫn phải đọc rõ
    colorTextDisabled: '#4a544d', colorBgContainerDisabled: '#f8f9f8', colorSuccess: '#2a6d38', colorWarning: '#b86a00', colorError: '#b3261e',
    colorText: '#1b211d', colorTextSecondary: '#5a645d', colorTextTertiary: '#5a645d', colorTextDescription: '#5a645d', colorTextPlaceholder: '#6b756e',
    colorBorder: '#c9d0ca', colorBorderSecondary: '#e1e5e1', colorBgLayout: '#f3f5f3',
    borderRadius: 8, fontSize: 14, controlHeight: 44, controlHeightSM: 32, controlHeightLG: 48, fontWeightStrong: 600,
    fontFamily: "'IBM Plex Sans', 'Segoe UI', Roboto, Arial, sans-serif",
  },
  components: {
    Button: { fontWeight: 500, primaryShadow: 'none', defaultShadow: 'none', dangerShadow: 'none', paddingInline: 16 },
    Table: { headerBg: '#f8f9f8', headerColor: '#5a645d', headerSplitColor: 'transparent', headerSortActiveBg: '#eff2ef', headerSortHoverBg: '#eff2ef', bodySortBg: 'transparent', rowHoverBg: '#f8f9f8',
      rowSelectedBg: '#f2f8f4', rowSelectedHoverBg: '#e6f0e8', borderColor: '#e1e5e1', cellPaddingBlockSM: 12, cellPaddingInlineSM: 12, footerBg: '#ffffff' },
    Menu: { itemHeight: 40, itemBorderRadius: 8, itemSelectedBg: '#e6f0e8', itemSelectedColor: '#1f5a2c', itemHoverBg: '#f3f5f3', subMenuItemBg: 'transparent', groupTitleColor: '#5a645d', itemColor: '#1b211d', activeBarBorderWidth: 0 },
    Card: { borderRadiusLG: 12 }, Modal: { borderRadiusLG: 12 }, Form: { itemMarginBottom: 20 },
  },
}
