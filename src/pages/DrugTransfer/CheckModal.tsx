import { Alert, App, Form, Input, Modal } from 'antd';
import { useState } from 'react';
import { submitCheck } from '@/services/txn/drugTransferTrace';

interface CheckModalProps {
  open: boolean;
  onClose: () => void;
  inoutNo?: string;
  completed: boolean;
  onSuccess: () => void;
}

export default function CheckModal({
  open,
  onClose,
  inoutNo,
  completed,
  onSuccess,
}: CheckModalProps) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);

  const handleOk = async () => {
    if (!inoutNo) return;
    const values = await form.validateFields();
    setSubmitting(true);
    try {
      const result = await submitCheck({ inoutNo, remark: values.remark });
      message.success(result.message);
      form.resetFields();
      onSuccess();
      onClose();
    } catch {
      // 请求层负责展示业务错误，保留弹窗供用户修正或切换登录用户。
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={completed ? '双人验收完成' : '确认验收'}
      open={open}
      onCancel={onClose}
      onOk={handleOk}
      okText={completed ? '关闭' : '以当前登录人确认'}
      confirmLoading={submitting}
      okButtonProps={{ disabled: completed }}
      destroyOnClose
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        message="验收身份取自当前登录会话"
        description="第一名用户确认后，须由另一名登录用户再次确认，系统才会把单据置为已验收并推进追溯码状态。"
      />
      <Form form={form} layout="vertical">
        <Form.Item name="remark" label="备注">
          <Input.TextArea rows={3} maxLength={200} placeholder="数量核对无误" />
        </Form.Item>
      </Form>
    </Modal>
  );
}
