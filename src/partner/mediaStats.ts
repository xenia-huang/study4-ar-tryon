/** One snapshot of the audio half of a live call, from RTCPeerConnection.getStats() and the SDP. */
export interface AudioStatFields {
  packetsSent: number;
  bytesSent: number;
  packetsReceived: number;
  bytesReceived: number;
  audioLevel: number;
  totalAudioEnergy: number;
  direction: string;
  currentDirection: string;
  senderId: string;
  senderState: string;
  senderEnabled: boolean;
  senderMuted: boolean;
  sdpAudio: string;
  pairType: string;
  localAudioTracks: number;
}

export function formatAudioStats(stat: AudioStatFields): string {
  const on = stat.senderEnabled ? 'enabled' : 'disabled';
  const mute = stat.senderMuted ? 'muted' : 'unmuted';
  return [
    `out packets ${stat.packetsSent} bytes ${stat.bytesSent}`,
    `in packets ${stat.packetsReceived} bytes ${stat.bytesReceived} level ${stat.audioLevel.toFixed(3)} energy ${stat.totalAudioEnergy.toFixed(3)}`,
    `transceiver ${stat.direction}/${stat.currentDirection}`,
    `sender ${stat.senderId} ${stat.senderState} ${on} ${mute}`,
    stat.sdpAudio,
    `pair ${stat.pairType}`,
    `localAudio ${stat.localAudioTracks}`,
  ].join(' · ');
}

function sdpSide(sdp: string | undefined, which: string): string {
  if (!sdp) return `${which} no-sdp`;
  const sections = sdp.split(/\r?\nm=/).slice(1).filter((part) => part.startsWith('audio'));
  if (sections.length === 0) return `${which} m=audio 0`;
  const dirs = sections.map((part) => part.match(/\r?\na=(sendrecv|sendonly|recvonly|inactive)/)?.[1] ?? 'no-dir');
  return `${which} m=audio ${sections.length} ${dirs.join('+')}`;
}

/** Read the audio sender, receiver, SDP direction, and selected candidate type. */
export async function readAudioStats(pc: RTCPeerConnection, localAudioTracks: number): Promise<AudioStatFields> {
  const stats = await pc.getStats();
  let packetsSent = 0;
  let bytesSent = 0;
  let packetsReceived = 0;
  let bytesReceived = 0;
  let audioLevel = 0;
  let totalAudioEnergy = 0;
  let selectedPair = '';
  const candidateType = new Map<string, string>();
  const pairLocal = new Map<string, string>();
  stats.forEach((report) => {
    const row = report as unknown as Record<string, unknown>;
    if (row.type === 'outbound-rtp' && row.kind === 'audio') {
      packetsSent += Number(row.packetsSent ?? 0);
      bytesSent += Number(row.bytesSent ?? 0);
    }
    if (row.type === 'inbound-rtp' && row.kind === 'audio') {
      packetsReceived += Number(row.packetsReceived ?? 0);
      bytesReceived += Number(row.bytesReceived ?? 0);
      audioLevel = Math.max(audioLevel, Number(row.audioLevel ?? 0));
      totalAudioEnergy = Math.max(totalAudioEnergy, Number(row.totalAudioEnergy ?? 0));
    }
    if (row.type === 'transport' && typeof row.selectedCandidatePairId === 'string') selectedPair = row.selectedCandidatePairId;
    if (row.type === 'candidate-pair' && typeof row.localCandidateId === 'string') {
      pairLocal.set(String(row.id), row.localCandidateId);
      if (!selectedPair && (row.nominated === true || row.selected === true)) selectedPair = String(row.id);
    }
    if ((row.type === 'local-candidate' || row.type === 'remote-candidate') && typeof row.candidateType === 'string') {
      candidateType.set(String(row.id), String(row.candidateType));
    }
  });
  const localId = selectedPair ? pairLocal.get(selectedPair) : undefined;
  const pairType = (localId && candidateType.get(localId)) || 'none';
  const transceiver = pc.getTransceivers().find((item) => item.receiver.track?.kind === 'audio' || item.sender.track?.kind === 'audio');
  const sender = pc.getSenders().find((item) => item.track?.kind === 'audio');
  const track = sender?.track ?? null;
  return {
    packetsSent,
    bytesSent,
    packetsReceived,
    bytesReceived,
    audioLevel,
    totalAudioEnergy,
    direction: transceiver?.direction ?? 'none',
    currentDirection: transceiver?.currentDirection || 'none',
    senderId: track?.id ?? 'null',
    senderState: track?.readyState ?? 'none',
    senderEnabled: track ? track.enabled : false,
    senderMuted: track ? track.muted : false,
    sdpAudio: `${sdpSide(pc.localDescription?.sdp, 'local')} · ${sdpSide(pc.remoteDescription?.sdp, 'remote')}`,
    pairType,
    localAudioTracks,
  };
}
