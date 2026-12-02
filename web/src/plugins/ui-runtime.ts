// The only plugin bare import facade. Vite resolves it in the app chunk graph;
// no remote module, runtime rewriting, eval, or second React runtime is involved.
export {
  createElement,
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { openapiClient } from '@/api/client'

export const pluginUIVersion = 'react-v1'

export const components = Object.freeze({
  Button,
  Input,
  Switch,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  Badge,
})

export const apiClient = Object.freeze({
  GET: openapiClient.GET,
  POST: openapiClient.POST,
  PUT: openapiClient.PUT,
  PATCH: openapiClient.PATCH,
  DELETE: openapiClient.DELETE,
})
