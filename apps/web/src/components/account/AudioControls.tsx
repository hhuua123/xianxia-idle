import { useAudioSettings } from '../../stores/audioSettings';
import { GameInput } from '../game/GameInput';
import { GameButton } from '../game/GameButton';

export function MuteButton() {
  const { muted, toggleMute } = useAudioSettings();
  return (
    <GameButton
      skin="custom"
      className="audio-mute"
      onClick={toggleMute}
      aria-pressed={muted}
      aria-label="全部静音"
    >
      <svg
        width="17"
        height="17"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M3 9h4l5-4v14l-5-4H3Z" />
        <path d={muted ? 'm16 10 5 5m0-5-5 5' : 'M16 9q3 3 0 6M19 6q6 6 0 12'} />
      </svg>
      {muted ? '取消静音' : '全部静音'}
    </GameButton>
  );
}

export function AudioControls() {
  const { musicVolume, setMusicVolume, muted } = useAudioSettings();
  return (
    <div className="ct-row audio-controls">
      <label htmlFor="music-volume">背景音乐</label>
      <GameInput
        id="music-volume"
        type="range"
        min={0}
        max={100}
        value={musicVolume}
        disabled={muted}
        aria-valuetext={musicVolume + '%'}
        onChange={(event) => setMusicVolume(event.currentTarget.valueAsNumber)}
      />
      <span>{musicVolume}%</span>
      <MuteButton />
    </div>
  );
}
