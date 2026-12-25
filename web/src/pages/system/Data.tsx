// Hệ thống → Dữ liệu (v3.3): Lưu dữ liệu về PC (mọi tài khoản) và Xóa dữ liệu (chỉ Quản trị)
import { useState } from 'react'
import { Tabs } from 'antd'
import { useApp } from '../../context'
import { PageHeader } from '../../components'
import Backup from './Backup'
import Purge from './Purge'

export default function Data() {
  const { isAdmin } = useApp()
  const [tab, setTab] = useState('save')
  return (
    <div className="panel">
      <PageHeader title="Dữ liệu" />
      <Tabs activeKey={tab} onChange={setTab} destroyOnHidden items={[
        { key: 'save', label: 'Lưu dữ liệu về PC', children: <Backup /> },
        ...(isAdmin ? [{ key: 'purge', label: 'Xóa dữ liệu', children: <Purge /> }] : []),
      ]} />
    </div>
  )
}
