import { StrictMode } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider, createBrowserRouter } from 'react-router-dom'
import { App as AntApp, ConfigProvider } from 'antd'
import viVN from 'antd/locale/vi_VN'
import dayjs from 'dayjs'
import 'dayjs/locale/vi'
import customParseFormat from 'dayjs/plugin/customParseFormat'
import './index.css'
import Shell from './Shell'
import { AppProvider, LookupProvider } from './context'
import { ErrorBoundary } from './boundary'
import { theme } from './theme'

dayjs.extend(customParseFormat)
dayjs.locale('vi')

// Data router: cần để hỏi trước khi rời form đang sửa dở (lib/leave.ts). Các đường dẫn khai ở Shell.tsx.
const router = createBrowserRouter([{ path: '*', element: <ErrorBoundary><AppProvider><LookupProvider><Shell /></LookupProvider></AppProvider></ErrorBoundary> }])

// Dấu * đỏ sau tên ô bắt buộc
const requiredMark = (label: ReactNode, { required }: { required: boolean }) => <>{label}{required && <span className="req"> *</span>}</>

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ConfigProvider locale={viVN} theme={theme} form={{ requiredMark }}>
      <AntApp>
        <RouterProvider router={router} />
      </AntApp>
    </ConfigProvider>
  </StrictMode>,
)
