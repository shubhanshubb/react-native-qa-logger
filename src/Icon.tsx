import React from 'react';
import { Image } from 'react-native';
import { ICONS, IconName } from './icons';

interface IconProps {
  name: IconName;
  size?: number;
  color: string;
}

/** An icon from assets/icons, tinted to the given color. */
export const Icon: React.FC<IconProps> = ({ name, size = 18, color }) => (
  <Image
    source={{ uri: `data:image/png;base64,${ICONS[name]}` }}
    style={{ width: size, height: size, tintColor: color }}
    fadeDuration={0}
    accessible={false}
  />
);
