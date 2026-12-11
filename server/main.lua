local dumped = false

local function LoadBlueprints()
    local helpers = StaticFindObject("/Script/AssetRegistry.Default__AssetRegistryHelpers")
    assert(helpers:IsValid(), "AssetRegistryHelpers is unavailable")

    local registry = helpers:GetAssetRegistry()
    assert(registry:IsValid(), "Asset registry is unavailable")

    local assets = {}
    local success = registry:GetAssetsByClass({
        PackageName = FName("/Script/Engine"),
        AssetName = FName("BlueprintGeneratedClass")
    }, assets, true)

    assert(success and #assets > 0, "Blueprint asset enumeration failed")

    local paths = {}
    for _, entry in ipairs(assets) do
        local asset = entry:get()
        paths[#paths + 1] = asset.PackageName:ToString()
            .. "." .. asset.AssetName:ToString()
    end

    table.sort(paths)

    print(string.format("[JMapDumper] Found %d Blueprint assets\n", #paths))

    local loaded, skipped = 0, 0

    for _, path in ipairs(paths) do
        if StaticFindObject(path):IsValid() then
            skipped = skipped + 1
        else
            print("[JMapDumper] Loading " .. path .. "\n")

            local _, found, success = LoadAsset(path)
            assert(found and success, "Failed to load " .. path)

            loaded = loaded + 1
        end
    end

    print(string.format(
        "[JMapDumper] Blueprints: %d loaded, %d already resident\n",
        loaded, skipped
    ))
end

RegisterLoadMapPostHook(function()
    if dumped then return end
    dumped = true

    ExecuteInGameThread(function()
        local ok, err = pcall(LoadBlueprints)

        if not ok then
            print("[JMapDumper] ERROR: " .. tostring(err) .. "\n")
            return
        end

        DumpJMAP(true, true)
    end, EGameThreadMethod.EngineTick)
end)
