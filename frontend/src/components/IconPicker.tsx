import React from 'react';
import { Input, Button } from 'antd';

interface IconPickerProps {
  /** Injected by Form.Item */
  value?: string;
  onChange?: (value: string) => void;
  presets: string[];
  placeholder?: string;
}

/**
 * Emoji input + preset buttons as ONE controlled field (SET-03): Form.Item only wires
 * value/onChange into its direct child, which used to be a plain <div>, so picking a
 * preset never reached the form.
 */
export const IconPicker: React.FC<IconPickerProps> = ({ value, onChange, presets, placeholder }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
    <Input
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange?.(e.target.value)}
      style={{ width: 120 }}
      maxLength={8}
    />
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      {presets.map((emoji) => (
        <Button
          key={emoji}
          size="small"
          type={value === emoji ? 'primary' : 'text'}
          aria-pressed={value === emoji}
          onClick={() => onChange?.(emoji)}
          style={{ fontSize: 16, padding: '2px 6px' }}
        >
          {emoji}
        </Button>
      ))}
    </div>
  </div>
);

export default IconPicker;
