import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { App as AntApp, ConfigProvider } from 'antd'
import viVN from 'antd/locale/vi_VN'
import dayjs from 'dayjs'
import 'dayjs/locale/vi'
import customParseFormat from 'dayjs/plugin/customParseFormat'
import './index.css'
import Shell from './Shell'
import { AppProvider, LookupProvider } from './context'

dayjs.extend(customParseFormat)
dayjs.locale('vi')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ConfigProvider locale={viVN} theme={{ token: { borderRadius: 4, colorPrimary: '#2f6b3c', colorLink: '#2f6b3c' } }}>
      <AntApp>
        <BrowserRouter>
          <AppProvider>
            <LookupProvider>
              <Shell />
            </LookupProvider>
          </AppProvider>
        </BrowserRouter>
      </AntApp>
    </ConfigProvider>
  </StrictMode>,
)
