import React, { useState, useEffect } from 'react'
import { X, Loader2, Download } from 'lucide-react'
import { getVideoUrl, downloadImageByUrl } from '../../../utils/webqqApi'
import { upgradeQqImageHttps } from '../../../utils/imageUrl'
import { useFallbackImage } from '../../../utils/useFallbackImage'
import { showToast, Portal } from '../../common'

export const ImagePreviewModal: React.FC<{ url: string | null; onClose: () => void }> = ({ url, onClose }) => {
  const baseUrl = url ? upgradeQqImageHttps(url) : ''
  const preview = useFallbackImage(baseUrl)

  if (!url) return null

  const downloadTarget = preview.directUrl || baseUrl

  const handleDownload = async (e: React.MouseEvent) => {
    e.stopPropagation()
    try {
      // 预览 url 已拼好最新 rkey; 从 path 末段猜文件名, downloadImageByUrl 会按 blob 类型补扩展名
      const name = new URL(downloadTarget, location.origin).pathname.split('/').pop() || 'image'
      await downloadImageByUrl(downloadTarget, name)
    } catch (err) {
      showToast((err as Error).message || '下载失败', 'error')
    }
  }

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/80"
        onClick={onClose}
      >
        <div className="absolute right-4 flex items-center gap-2 z-10" style={{ top: 'max(1rem, env(safe-area-inset-top))' }}>
          <button
            onClick={handleDownload}
            title="下载图片"
            className="p-2.5 text-white/80 hover:text-white bg-black/50 rounded-full"
          >
            <Download size={22} />
          </button>
          <button
            onClick={onClose}
            className="p-2.5 text-white/80 hover:text-white bg-black/50 rounded-full"
          >
            <X size={22} />
          </button>
        </div>
        {preview.loading && !preview.loaded && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none text-white/80">
            <Loader2 size={28} className="animate-spin" />
          </div>
        )}
        {preview.error && (
          <div className="text-white/80 text-sm px-4 py-2 rounded-lg bg-black/50" onClick={(e) => e.stopPropagation()}>
            图片加载失败
          </div>
        )}
        {preview.displaySrc && !preview.error && (
          <img
            ref={preview.imgRef}
            key={preview.displaySrc}
            src={preview.displaySrc}
            alt="预览"
            referrerPolicy="no-referrer"
            className={`max-w-[94vw] max-h-[90dvh] object-contain transition-opacity ${preview.loaded ? 'opacity-100' : 'opacity-0'}`}
            onClick={(e) => e.stopPropagation()}
            onLoad={preview.onLoad}
            onError={preview.onError}
          />
        )}
      </div>
    </Portal>
  )
}

export const VideoPreviewModal: React.FC<{ 
  videoInfo: { fileUuid: string; isGroup: boolean } | null
  onClose: () => void 
}> = ({ videoInfo, onClose }) => {
  const [url, setUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  
  useEffect(() => {
    if (!videoInfo) {
      setUrl(null)
      setError(null)
      return
    }
    
    setLoading(true)
    setError(null)
    getVideoUrl(videoInfo.fileUuid, videoInfo.isGroup)
      .then(setUrl)
      .catch(e => setError(e.message || '获取视频失败'))
      .finally(() => setLoading(false))
  }, [videoInfo])
  
  if (!videoInfo) return null
  
  return (
    <Portal>
      <div
        className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/80"
        onClick={onClose}
      >
        <button
          onClick={onClose}
          className="absolute right-4 p-2.5 text-white/80 hover:text-white bg-black/50 rounded-full z-10"
          style={{ top: 'max(1rem, env(safe-area-inset-top))' }}
        >
          <X size={22} />
        </button>
        {loading && (
          <div className="text-white flex items-center gap-2">
            <Loader2 size={24} className="animate-spin" />
            加载中...
          </div>
        )}
        {error && (
          <div className="text-red-400 px-4 text-center max-w-[90vw] break-words [overflow-wrap:anywhere]">{error}</div>
        )}
        {url && !loading && (
          <video
            src={url}
            controls
            autoPlay
            playsInline
            className="max-w-[94vw] max-h-[90dvh]"
            onClick={(e) => e.stopPropagation()}
          />
        )}
      </div>
    </Portal>
  )
}
