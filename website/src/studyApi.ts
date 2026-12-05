import {apiRequest,apiStream} from './apiClient';
export function studyApi(body: Record<string, unknown>, signal?: AbortSignal) {
 return apiRequest('/api/study',body,signal);
}
export function studyChatStream(body: Record<string, unknown>, onDelta: (text: string) => void, signal?: AbortSignal) {
 return apiStream('/api/study',body,onDelta,signal);
}
