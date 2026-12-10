import { createContext, useContext } from 'react'

export const PipelineBoardContext = createContext('')
export const usePipelineBoard = () => useContext(PipelineBoardContext)
