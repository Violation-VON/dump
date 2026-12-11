local dumped = false
RegisterInitGameStatePostHook(function()
    if dumped then return end
    dumped = true
    DumpJMAP(true, true)
end)
