import React from 'react';
import { useLocation } from 'react-router';

/** Shows the address a test navigated to. */
export const LocationProbe: React.FC = () => {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}{location.search}</output>;
};
